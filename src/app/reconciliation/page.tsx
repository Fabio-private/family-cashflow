"use client";

import { useState, useCallback, useEffect, useMemo } from "react";
import { Upload, CheckCircle2, AlertTriangle, FileSpreadsheet, Plus, Landmark, Smartphone } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import type { Account, BankTransaction, FamilyMember, ReconciliationResult, Transaction } from "@/lib/types";
import { parseExcelFile } from "@/lib/bankStatementParser";
import { matchTransactions } from "@/lib/transactionMatcher";
import { accountLabel } from "@/lib/familyScope";
import { formatEUR, formatDayShort } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { MovementCard } from "@/components/member/MovementCard";

type Tab = "matched" | "bank" | "app";

const signed = (n: number) => `${n < 0 ? "−" : "+"}${formatEUR(Math.abs(n))}`;

export default function ReconciliationPage() {
    const { member } = useAuth();
    const toast = useToast();
    const [file, setFile] = useState<File | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<ReconciliationResult | null>(null);
    const [selectedAccount, setSelectedAccount] = useState<string>("");
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [tab, setTab] = useState<Tab>("bank");
    const [addingId, setAddingId] = useState<string | null>(null);

    const fetchSetup = useCallback(async () => {
        if (!member?.family_id) return;
        const [acc, mem] = await Promise.all([
            supabase.from("accounts").select("*").eq("family_id", member.family_id).order("name"),
            supabase.from("family_members").select("*").eq("family_id", member.family_id),
        ]);
        const list = (acc.data as Account[]) ?? [];
        setAccounts(list);
        setMembers((mem.data as FamilyMember[]) ?? []);
        // Preseleziona Fideuram (conto comune) se esiste
        const fideuram = list.find(a => a.name.toLowerCase().includes("fideuram"));
        setSelectedAccount(prev => prev || fideuram?.id || "");
    }, [member?.family_id]);

    useEffect(() => {
        fetchSetup();
    }, [fetchSetup]);

    const labelOf = useCallback((a: Account) => {
        const l = accountLabel(a);
        return accounts.filter(x => accountLabel(x) === l).length > 1 ? a.name : l;
    }, [accounts]);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (f) {
            setFile(f);
            setError(null);
            setResult(null);
        }
    };

    const handleReconcile = async () => {
        if (!file || !selectedAccount || !member?.family_id) return;
        setIsLoading(true);
        setError(null);
        try {
            const bankTransactions = await parseExcelFile(file);
            if (bankTransactions.length === 0) {
                throw new Error("Nessun movimento trovato nel file. Verifica il formato.");
            }

            // Confronta solo il periodo coperto dall'estratto (±3 giorni), non tutto lo storico
            const dates = bankTransactions.map(b => b.date).sort();
            const pad = (iso: string, days: number) => {
                const [y, m, d] = iso.split("-").map(Number);
                const dt = new Date(y, m - 1, d + days);
                return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
            };

            const { data: appTxs, error: fetchError } = await supabase
                .from("transactions")
                .select("*, categories(name), accounts(name, owner_id)")
                .eq("family_id", member.family_id)
                .eq("account_id", selectedAccount)
                .gte("date", pad(dates[0], -3))
                .lte("date", pad(dates[dates.length - 1], 3))
                .order("date", { ascending: false });
            if (fetchError) throw fetchError;

            const res = matchTransactions(bankTransactions, (appTxs as Transaction[]) || [], {
                dateTolerance: 2,
                amountTolerance: 0.01,
                useFuzzyMatching: false,
            });
            setResult(res);
            setTab(res.unmatchedBank.length > 0 ? "bank" : res.unmatchedApp.length > 0 ? "app" : "matched");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Errore durante il confronto";
            setError(msg);
            toast(msg, "error");
        } finally {
            setIsLoading(false);
        }
    };

    /** Crea in app un movimento presente solo in banca. */
    const addFromBank = async (b: BankTransaction) => {
        if (!member?.family_id || !result) return;
        const acc = accounts.find(a => a.id === selectedAccount);
        setAddingId(b.id);
        const { data, error: insErr } = await supabase
            .from("transactions")
            .insert({
                amount: Math.abs(b.amount),
                description: b.description || "Movimento bancario",
                type: b.amount < 0 ? "expense" : "income",
                date: b.date,
                account_id: selectedAccount,
                payer_id: acc?.owner_id ?? member.id,
                beneficiary_id: null,
                category_id: null,
                family_id: member.family_id,
            })
            .select("*, categories(name), accounts(name, owner_id)")
            .single();
        setAddingId(null);
        if (insErr || !data) {
            toast("Errore: " + (insErr?.message ?? "inserimento non riuscito"), "error");
            return;
        }
        setResult(prev => prev && {
            ...prev,
            matched: [...prev.matched, { bankTransaction: b, appTransaction: data as Transaction, matchScore: 100, status: "matched" }],
            unmatchedBank: prev.unmatchedBank.filter(x => x.id !== b.id),
            summary: { ...prev.summary, matched: prev.summary.matched + 1, unmatchedBank: prev.summary.unmatchedBank - 1 },
        });
        window.dispatchEvent(new Event("transactions-changed"));
        toast("Movimento aggiunto (senza categoria: completalo da Movimenti)");
    };

    const counts = useMemo(() => ({
        matched: result?.matched.length ?? 0,
        bank: result?.unmatchedBank.length ?? 0,
        app: result?.unmatchedApp.length ?? 0,
    }), [result]);

    const TABS: { id: Tab; label: string; tone: string }[] = [
        { id: "matched", label: "Abbinati", tone: "bg-emerald-600 border-emerald-600" },
        { id: "bank", label: "Solo in banca", tone: "bg-amber-500 border-amber-500" },
        { id: "app", label: "Solo in app", tone: "bg-orange-600 border-orange-600" },
    ];

    return (
        <div className="space-y-4 md:space-y-6 animate-up">
            <PageHeader title="Riconciliazione" subtitle="Confronta l'estratto conto con i movimenti registrati" />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,380px)_1fr] lg:items-start">
                {/* Impostazioni */}
                <section className="soft-card space-y-4">
                    <div>
                        <p className="field-label">Conto</p>
                        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1 lg:flex-wrap">
                            {accounts.map(a => (
                                <button key={a.id} onClick={() => { setSelectedAccount(a.id); setResult(null); }}
                                    className={`chip ${selectedAccount === a.id ? "chip-active" : ""}`}>
                                    {labelOf(a)}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <p className="field-label">Estratto conto (Excel o CSV)</p>
                        <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="sr-only" id="file-upload" />
                        <label htmlFor="file-upload"
                            className="flex flex-col items-center justify-center gap-2 min-h-32 w-full rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/60 p-5 text-center cursor-pointer active:bg-indigo-100 hover:bg-indigo-50">
                            {file ? <FileSpreadsheet size={28} className="text-indigo-600" /> : <Upload size={28} className="text-indigo-600" />}
                            <span className="text-[15px] font-bold text-indigo-700 break-all">{file ? file.name : "Tocca per scegliere il file"}</span>
                            <span className="text-xs text-indigo-500">{file ? "Tocca per cambiarlo" : "Export movimenti dalla banca (.xlsx, .xls, .csv)"}</span>
                        </label>
                    </div>

                    {error && <p className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-sm font-semibold text-rose-700">{error}</p>}

                    <button onClick={handleReconcile} disabled={!file || !selectedAccount || isLoading} className="btn-primary w-full">
                        {isLoading ? "Elaborazione…" : "Confronta"}
                    </button>
                </section>

                {/* Risultati */}
                <section className="space-y-3 min-w-0">
                    {!result ? (
                        <div className="soft-card">
                            <EmptyState icon={Landmark} title="Nessun confronto"
                                text="Scegli il conto, carica l'estratto conto e tocca «Confronta»." />
                        </div>
                    ) : (
                        <>
                            <div className="grid grid-cols-3 gap-2">
                                {TABS.map(t => (
                                    <button key={t.id} onClick={() => setTab(t.id)}
                                        className={`min-h-16 rounded-2xl border px-2 py-2 text-center transition active:scale-[0.98]
                                            ${tab === t.id ? `${t.tone} text-white` : "bg-white border-slate-200 text-slate-700"}`}>
                                        <span className="block text-xl font-extrabold tabular-nums">{counts[t.id]}</span>
                                        <span className="block text-xs font-bold leading-tight">{t.label}</span>
                                    </button>
                                ))}
                            </div>
                            <p className="text-xs text-slate-500 px-1">
                                Differenza tra i totali: {formatEUR(Math.abs(result.summary.balanceDifference))}
                            </p>

                            <div className="card px-4 py-1">
                                {tab === "matched" && (
                                    counts.matched === 0 ? <EmptyState icon={CheckCircle2} title="Nessun abbinamento" /> : (
                                        <ul className="divide-y divide-slate-100">
                                            {result.matched.map(m => (
                                                <li key={m.bankTransaction.id} className="py-3">
                                                    <BankRow b={m.bankTransaction} />
                                                    {m.appTransaction && (
                                                        <div className="mt-2 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2">
                                                            <Smartphone size={16} className="text-emerald-600 mt-0.5 shrink-0" />
                                                            <div className="min-w-0 flex-1 text-sm">
                                                                <p className="font-semibold text-emerald-900 truncate">{m.appTransaction.description || "—"}</p>
                                                                <p className="text-xs text-emerald-700">
                                                                    {formatDayShort(m.appTransaction.date)} · {formatEUR(Number(m.appTransaction.amount))}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    )}
                                                    {m.issues && m.issues.length > 0 && (
                                                        <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                                                            <AlertTriangle size={14} /> {m.issues.join(" · ")}
                                                        </p>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )
                                )}

                                {tab === "bank" && (
                                    counts.bank === 0 ? <EmptyState icon={CheckCircle2} title="Tutto registrato" text="Ogni movimento della banca è presente in app." /> : (
                                        <ul className="divide-y divide-slate-100">
                                            {result.unmatchedBank.map(b => (
                                                <li key={b.id} className="py-3 flex items-center gap-3">
                                                    <div className="min-w-0 flex-1"><BankRow b={b} /></div>
                                                    <button onClick={() => addFromBank(b)} disabled={addingId !== null}
                                                        className="btn-primary min-h-11 px-3 text-sm shrink-0">
                                                        <Plus size={16} /> {addingId === b.id ? "…" : "Aggiungi"}
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    )
                                )}

                                {tab === "app" && (
                                    counts.app === 0 ? <EmptyState icon={CheckCircle2} title="Nessuna differenza" text="Tutti i movimenti in app sono anche in banca." /> : (
                                        <div className="divide-y divide-slate-100">
                                            {result.unmatchedApp.map(t => <MovementCard key={t.id} t={t} members={members} />)}
                                        </div>
                                    )
                                )}
                            </div>
                        </>
                    )}
                </section>
            </div>
        </div>
    );
}

function BankRow({ b }: { b: BankTransaction }) {
    return (
        <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-900 text-sm leading-snug line-clamp-2">{b.description}</p>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1"><Landmark size={12} /> {formatDayShort(b.date)}</p>
            </div>
            <span className={`font-extrabold tabular-nums shrink-0 ${b.amount < 0 ? "text-slate-900" : "text-emerald-600"}`}>{signed(b.amount)}</span>
        </div>
    );
}
