"use client";

import { MiscategorizedFix } from "@/components/import/MiscategorizedFix";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { endOfMonth, format, startOfMonth } from "date-fns";
import {
    AlertCircle,
    ArrowLeft,
    CalendarCheck2,
    CheckCircle2,
    ChevronDown,
    CreditCard,
    FileSpreadsheet,
    Home,
    Landmark,
    ListOrdered,
    Upload,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import type { Account, Category, FamilyMember, Transaction, TransactionType } from "@/lib/types";
import { formatDayLong, formatDayShort, formatEUR, formatEURCompact, formatMonthLabel, monthKey, parseLocalDate } from "@/lib/format";
import { isJointAccount, isMealVoucherAccount, parentsOf } from "@/lib/familyScope";
import { selectGroupExpenses } from "@/lib/rebalance";
import { parseStatementFile, type StatementRow } from "@/lib/statement/parseStatement";
import {
    VIRTUAL_CATEGORIES,
    createCategorizer,
    merchantKey,
    type HistoryItem,
} from "@/lib/statement/categorize";
import { dedupeRows, type DedupeStatus, type ExistingTx } from "@/lib/statement/dedupe";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/EmptyState";
import { ConfirmSheet, Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { categoryIcon } from "@/components/dashboard/categoryIcon";
import { PALETTE } from "@/components/dashboard/stats";

// ---------------------------------------------------------------------------
// Tipi e helper
// ---------------------------------------------------------------------------

type Step = "upload" | "review" | "done";

interface ImportRow {
    row: StatementRow;
    status: DedupeStatus;
    include: boolean;
    type: TransactionType;
    categoryId: string | null;
    beneficiaryId: string | null;
    /** Payer ricavato dal testo (quote): ha priorità su carta e profilo attivo */
    fixedPayerId: string | null;
    description: string;
    reason: string;
    isTransferIn: boolean;
}

type CardOwners = Record<string, string>;

interface DoneSummary {
    month: string;
    imported: number;
    total: number;
    joint: number;
    byParent: { id: string; name: string; value: number }[];
    mealVouchers: number;
    topCategories: { name: string; value: number }[];
}

const TX_SELECT = "*, categories(id, name, type), accounts(id, name, owner_id)";
const cardOwnersKey = (familyId: string) => `cashflow:card-owners:${familyId}`;

function readCardOwners(familyId: string | undefined): CardOwners {
    if (!familyId || typeof window === "undefined") return {};
    try {
        const raw = window.localStorage.getItem(cardOwnersKey(familyId));
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === "object" ? (parsed as CardOwners) : {};
    } catch {
        return {};
    }
}

const shiftDays = (iso: string, days: number) => {
    const d = parseLocalDate(iso);
    d.setDate(d.getDate() + days);
    return format(d, "yyyy-MM-dd");
};

const errMsg = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "errore sconosciuto");

/** Mese prevalente dell'estratto (yyyy-MM). */
function mainMonth(rows: StatementRow[]): string {
    const count = new Map<string, number>();
    rows.forEach(r => count.set(monthKey(r.date), (count.get(monthKey(r.date)) ?? 0) + 1));
    return [...count.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? format(new Date(), "yyyy-MM");
}

// ---------------------------------------------------------------------------
// Pagina
// ---------------------------------------------------------------------------

export default function ImportStatementPage() {
    const { member } = useAuth();
    const toast = useToast();
    const familyId = member?.family_id;

    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [history, setHistory] = useState<(HistoryItem & { date: string })[]>([]);
    const [setupLoading, setSetupLoading] = useState(true);
    const [setupError, setSetupError] = useState<string | null>(null);

    const [step, setStep] = useState<Step>("upload");
    const [fileName, setFileName] = useState("");
    const [parsing, setParsing] = useState(false);
    const [parseError, setParseError] = useState<string | null>(null);
    const [rows, setRows] = useState<ImportRow[]>([]);
    const [period, setPeriod] = useState<{ from: string; to: string } | null>(null);
    const [cardOwners, setCardOwners] = useState<CardOwners>(() => readCardOwners(familyId));
    const [showDetail, setShowDetail] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [importing, setImporting] = useState(false);
    const [done, setDone] = useState<DoneSummary | null>(null);
    const busyRef = useRef(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const jointAccount = useMemo(
        () => accounts.find(a => isJointAccount(a) && a.name.toLowerCase().includes("fideuram")) ?? accounts.find(isJointAccount),
        [accounts],
    );
    const parents = useMemo(() => parentsOf(members), [members]);
    const defaultPayerId = parents.some(p => p.id === member?.id) ? member!.id : parents[0]?.id ?? member?.id ?? "";

    // ---- Caricamento dati famiglia + storico del conto comune ----
    const loadSetup = useCallback(async () => {
        if (!familyId) return;
        setSetupLoading(true);
        const [m, c, a] = await Promise.all([
            supabase.from("family_members").select("*").eq("family_id", familyId),
            supabase.from("categories").select("*").eq("family_id", familyId).order("name"),
            supabase.from("accounts").select("*").eq("family_id", familyId),
        ]);
        const err = m.error || c.error || a.error;
        const accs = (a.data ?? []) as Account[];
        const joint = accs.find(x => isJointAccount(x) && x.name.toLowerCase().includes("fideuram")) ?? accs.find(isJointAccount);
        let hist: (HistoryItem & { date: string })[] = [];
        let histErr = null;
        if (joint) {
            const h = await supabase
                .from("transactions")
                .select("description, category_id, beneficiary_id, type, date")
                .eq("family_id", familyId)
                .eq("account_id", joint.id)
                .order("date", { ascending: false })
                .limit(2000);
            hist = (h.data ?? []) as (HistoryItem & { date: string })[];
            histErr = h.error;
        }
        setMembers((m.data ?? []) as FamilyMember[]);
        setCategories((c.data ?? []) as Category[]);
        setAccounts(accs);
        setHistory(hist);
        setSetupError(err || histErr ? "Impossibile caricare i dati della famiglia. Controlla la connessione e riprova." : null);
        setSetupLoading(false);
    }, [familyId]);

    useEffect(() => {
        loadSetup();
    }, [loadSetup]);

    const lastJointDate = useMemo(() => history.find(h => h.type === "expense")?.date ?? null, [history]);

    /** Categorie per i chip: quelle della famiglia + "Amazon" virtuale se va creata. */
    const categoryOptions = useMemo(() => {
        const usage = new Map<string, number>();
        history.forEach(h => h.category_id && usage.set(h.category_id, (usage.get(h.category_id) ?? 0) + 1));
        rows.forEach(r => r.categoryId && usage.set(r.categoryId, (usage.get(r.categoryId) ?? 0) + 1));
        const list: { id: string; name: string; type: TransactionType }[] = categories.map(c => ({ id: c.id, name: c.name, type: c.type }));
        for (const [id, v] of Object.entries(VIRTUAL_CATEGORIES)) {
            if (!categories.some(c => c.type === v.type && c.name.trim().toLowerCase() === v.name.toLowerCase())) {
                list.push({ id, name: v.name, type: v.type });
            }
        }
        return list.sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.name.localeCompare(b.name));
    }, [categories, history, rows]);
    const categoryName = useCallback((id: string | null) => categoryOptions.find(c => c.id === id)?.name ?? "Altro", [categoryOptions]);
    const memberName = useCallback((id: string | null) => (id ? members.find(m => m.id === id)?.name ?? "—" : "Famiglia"), [members]);

    // ---- Step 1 → 2: lettura, categorizzazione, deduplica ----
    const handleFile = async (file: File) => {
        if (!familyId) return;
        if (!jointAccount) {
            setParseError("Non trovo il conto comune (conto senza intestatario). Crealo prima di importare l'estratto.");
            return;
        }
        setParsing(true);
        setParseError(null);
        setFileName(file.name);
        try {
            const parsed = await parseStatementFile(file);
            if (!parsed.rows.length || !parsed.from || !parsed.to) throw new Error("Il file non contiene movimenti.");

            const from = [shiftDays(parsed.from, -3), format(startOfMonth(parseLocalDate(parsed.from)), "yyyy-MM-dd")].sort()[0];
            const to = [shiftDays(parsed.to, 3), format(endOfMonth(parseLocalDate(parsed.to)), "yyyy-MM-dd")].sort()[1];
            const { data: existingData, error: exErr } = await supabase
                .from("transactions")
                .select("id, date, amount, type, payer_id, description, categories(name)")
                .eq("family_id", familyId)
                .eq("account_id", jointAccount.id)
                .gte("date", from)
                .lte("date", to);
            if (exErr) throw exErr;
            const existing: ExistingTx[] = ((existingData ?? []) as unknown as (ExistingTx & { categories: { name: string } | null })[]).map(t => ({
                ...t,
                categoryName: t.categories?.name ?? null,
            }));

            const categorize = createCategorizer({ categories, members, history });
            const suggested = parsed.rows.map(row => ({ row, s: categorize(row) }));
            const giroIds = new Set(categories.filter(c => c.name.toLowerCase().includes("giroconto")).map(c => c.id));
            const dd = dedupeRows(
                suggested.map(({ row, s }) => ({
                    id: row.id,
                    date: row.date,
                    amount: Math.abs(row.amount),
                    type: s.type,
                    isTransferIn: s.type === "income" && !!s.categoryId && giroIds.has(s.categoryId),
                    payerId: s.payerId,
                })),
                existing,
            );

            const next: ImportRow[] = suggested.map(({ row, s }) => {
                const status = dd.get(row.id)?.status ?? "new";
                return {
                    row,
                    status,
                    include: status === "new",
                    type: s.type,
                    categoryId: s.categoryId,
                    beneficiaryId: s.beneficiaryId,
                    fixedPayerId: s.payerId,
                    description: s.description,
                    reason: s.reason,
                    isTransferIn: s.type === "income" && !!s.categoryId && giroIds.has(s.categoryId),
                };
            });
            setRows(next);
            setPeriod({ from: parsed.from, to: parsed.to });
            setShowDetail(false);
            setStep("review");
        } catch (e) {
            const msg = errMsg(e);
            setParseError(msg);
            toast(msg, "error");
        } finally {
            setParsing(false);
            if (fileInput.current) fileInput.current.value = "";
        }
    };

    const reset = () => {
        setStep("upload");
        setRows([]);
        setPeriod(null);
        setParseError(null);
        setFileName("");
        setDone(null);
    };

    // ---- Riepilogo ----
    const included = rows.filter(r => r.include);
    const stats = useMemo(() => {
        const inc = rows.filter(r => r.include);
        const out = inc.filter(r => r.type === "expense").reduce((a, r) => a + Math.abs(r.row.amount), 0);
        const inn = inc.filter(r => r.type === "income").reduce((a, r) => a + Math.abs(r.row.amount), 0);
        const byCat = new Map<string, number>();
        inc.filter(r => r.type === "expense").forEach(r => {
            const n = categoryName(r.categoryId);
            byCat.set(n, (byCat.get(n) ?? 0) + Math.abs(r.row.amount));
        });
        const cats = [...byCat.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
        return {
            out,
            inn,
            cats,
            dup: rows.filter(r => r.status === "duplicate").length,
            pending: inc.filter(r => !r.row.booked).length,
        };
    }, [rows, categoryName]);
    const cardSuffixes = useMemo(() => [...new Set(rows.map(r => r.row.cardSuffix).filter((x): x is string => !!x))].sort(), [rows]);

    const setCardOwner = (suffix: string, memberId: string | null) => {
        setCardOwners(prev => {
            const next = { ...prev };
            if (memberId) next[suffix] = memberId;
            else delete next[suffix];
            try {
                if (familyId) window.localStorage.setItem(cardOwnersKey(familyId), JSON.stringify(next));
            } catch {
                /* storage non disponibile */
            }
            return next;
        });
    };

    const payerFor = useCallback(
        (r: ImportRow) => {
            const byCard = r.row.cardSuffix ? cardOwners[r.row.cardSuffix] : undefined;
            const valid = (id: string | null | undefined) => !!id && members.some(m => m.id === id);
            return (valid(r.fixedPayerId) && r.fixedPayerId) || (valid(byCard) && byCard) || defaultPayerId;
        },
        [cardOwners, members, defaultPayerId],
    );

    // ---- Import ----
    const runImport = async () => {
        if (busyRef.current || !familyId || !jointAccount) return;
        const toInsert = rows.filter(r => r.include);
        if (!toInsert.length) return;
        busyRef.current = true;
        setImporting(true);
        try {
            // Categorie create al bisogno ("Amazon", "Altro", "Altre entrate"): mai una categoria a caso
            const createdIds = new Map<string, string>();
            for (const [virtualId, v] of Object.entries(VIRTUAL_CATEGORIES)) {
                if (!toInsert.some(r => r.categoryId === virtualId)) continue;
                const existing = categories.find(c => c.type === v.type && c.name.trim().toLowerCase() === v.name.toLowerCase());
                if (existing) { createdIds.set(virtualId, existing.id); continue; }
                const { data, error } = await supabase
                    .from("categories")
                    .insert({ name: v.name, type: v.type, family_id: familyId })
                    .select("*")
                    .single();
                if (error || !data) throw new Error(`Categoria ${v.name} non creata: ${error?.message ?? "errore"}`);
                createdIds.set(virtualId, (data as Category).id);
                setCategories(prev => [...prev, data as Category]);
            }
            const fallbackCat = (type: TransactionType) =>
                categories.find(c => c.type === type && c.name.trim().toLowerCase() === "altro")?.id ?? null;
            const giroExpense = categories.find(c => c.type === "expense" && c.name.toLowerCase().includes("giroconto"));

            const payload = toInsert.flatMap(r => {
                const payer = payerFor(r);
                const categoryId = r.categoryId && createdIds.has(r.categoryId) ? createdIds.get(r.categoryId)! : r.categoryId ?? fallbackCat(r.type);
                const base = {
                    amount: Math.round(Math.abs(r.row.amount) * 100) / 100,
                    description: r.description.trim() || "Movimento bancario",
                    type: r.type,
                    date: r.row.date,
                    category_id: categoryId,
                    payer_id: payer,
                    beneficiary_id: r.type === "income" ? null : r.beneficiaryId,
                    account_id: jointAccount.id,
                    family_id: familyId,
                };
                // Quota versata da un genitore: come il pulsante della Home, registriamo anche l'uscita dal suo conto personale
                const personal = accounts.find(a => a.owner_id === payer && !isMealVoucherAccount(a));
                if (r.isTransferIn && r.type === "income" && personal && giroExpense) {
                    return [base, {
                        ...base,
                        description: `Uscita Quota: ${base.description}`,
                        type: "expense" as const,
                        category_id: giroExpense.id,
                        account_id: personal.id,
                    }];
                }
                return [base];
            });

            const { error } = await supabase.from("transactions").insert(payload);
            if (error) throw error;

            window.dispatchEvent(new CustomEvent("transactions-changed"));
            toast(toInsert.length === 1 ? "1 movimento importato" : `${toInsert.length} movimenti importati`, "success");
            setConfirmOpen(false);

            const month = mainMonth(toInsert.map(r => r.row));
            setDone(await buildDoneSummary(familyId, month, members, toInsert.length));
            setStep("done");
            void loadSetup();
        } catch (e) {
            toast(`Import non riuscito: ${errMsg(e)}`, "error");
        } finally {
            busyRef.current = false;
            setImporting(false);
        }
    };

    // ---- Modifica righe (facoltativa) ----
    const editing = rows.find(r => r.row.id === editingId) ?? null;
    const saveEdit = (patch: Partial<ImportRow>, applyToMerchant: boolean) => {
        if (!editing) return;
        const key = merchantKey(editing.row.merchant).full;
        setRows(prev =>
            prev.map(r => {
                if (r.row.id === editing.row.id) return { ...r, ...patch, reason: "Modificato da te" };
                if (applyToMerchant && key && merchantKey(r.row.merchant).full === key && r.type === (patch.type ?? editing.type)) {
                    const { categoryId, beneficiaryId, description } = patch;
                    return { ...r, categoryId: categoryId ?? r.categoryId, beneficiaryId: beneficiaryId === undefined ? r.beneficiaryId : beneficiaryId, description: description ?? r.description, reason: "Modificato da te" };
                }
                return r;
            }),
        );
        setEditingId(null);
    };

    // ---------------------------------------------------------------------------
    // Render
    // ---------------------------------------------------------------------------

    return (
        <div className="max-w-2xl mx-auto space-y-4 animate-up">
            <PageHeader
                title="Estratto conto comune"
                subtitle={jointAccount ? `Importa i movimenti di ${jointAccount.name}` : "Importa i movimenti del conto cointestato"}
                action={step === "upload" ? (
                    <Link href="/share" aria-label="Indietro" className="tap-target rounded-2xl text-slate-500 active:bg-slate-100">
                        <ArrowLeft size={22} />
                    </Link>
                ) : undefined}
            />

            {setupError && (
                <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
                    <AlertCircle size={20} className="shrink-0" />
                    <span className="flex-1">{setupError}</span>
                    <button type="button" onClick={() => loadSetup()} className="min-h-11 px-3 rounded-xl font-bold active:bg-rose-100">Riprova</button>
                </div>
            )}

            {step === "upload" && familyId && jointAccount && !setupLoading && (
                <MiscategorizedFix familyId={familyId} jointAccountId={jointAccount.id} categories={categories} members={members} onFixed={loadSetup} />
            )}

            {step === "upload" && (
                <section className="soft-card space-y-4">
                    <p className="text-[15px] text-slate-600">
                        Carica l&apos;export Excel Fideuram del conto comune: le spese vengono riconosciute e categorizzate in automatico,
                        senza duplicare quelle già presenti.
                    </p>

                    <input ref={fileInput} id="statement-file" type="file" accept=".xlsx,.xls,.csv" className="sr-only"
                        disabled={parsing || setupLoading}
                        onChange={e => { const f = e.target.files?.[0]; if (f) void handleFile(f); }} />
                    <label htmlFor="statement-file"
                        className={`flex flex-col items-center justify-center gap-2 min-h-44 w-full rounded-3xl border-2 border-dashed p-6 text-center transition
                            ${parsing || setupLoading ? "border-slate-200 bg-slate-50 cursor-wait" : "border-indigo-200 bg-indigo-50/60 cursor-pointer active:bg-indigo-100"}`}>
                        {parsing ? <FileSpreadsheet size={34} className="text-indigo-500 animate-pulse" /> : <Upload size={34} className="text-indigo-600" />}
                        <span className="text-base font-extrabold text-indigo-700 break-all">
                            {parsing ? `Lettura di ${fileName}…` : setupLoading ? "Preparazione…" : "Tocca per scegliere il file"}
                        </span>
                        <span className="text-[13px] text-indigo-500">Lista operazioni (.xlsx, .xls o .csv)</span>
                    </label>

                    {parseError && (
                        <p role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-sm font-semibold text-rose-700">{parseError}</p>
                    )}

                    <div className="flex items-center gap-3 rounded-2xl bg-slate-50 px-3 py-3">
                        <CalendarCheck2 size={20} className="text-slate-400 shrink-0" />
                        {setupLoading ? <Skeleton className="h-4 w-48" /> : (
                            <p className="text-sm text-slate-600">
                                {lastJointDate
                                    ? <>Ultimo movimento sul conto comune: <b className="text-slate-900">{formatDayLong(lastJointDate)}</b></>
                                    : "Nessun movimento ancora registrato sul conto comune."}
                            </p>
                        )}
                    </div>
                    <p className="text-[13px] text-slate-500">
                        Dall&apos;app Fideuram: Conti e carte → Lista movimenti → scegli il periodo → Esporta in Excel.
                    </p>
                </section>
            )}

            {step === "review" && period && (
                <>
                    {/* Riepilogo */}
                    <section className="soft-card space-y-4">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="section-title">Periodo</p>
                                <p className="text-lg font-extrabold text-slate-900">{formatDayShort(period.from)} – {formatDayShort(period.to)} {period.to.slice(0, 4)}</p>
                                <p className="text-[13px] text-slate-500 truncate">{fileName}</p>
                            </div>
                            <span className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"><Landmark size={22} /></span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <Stat label="Nuovi da importare" value={String(included.length)} tone="text-indigo-700" />
                            <Stat label="Già presenti (saltati)" value={String(stats.dup)} tone="text-slate-700" />
                            <Stat label="Uscite" value={formatEUR(stats.out)} tone="text-slate-900" />
                            <Stat label="Entrate" value={formatEUR(stats.inn)} tone="text-emerald-600" />
                        </div>
                        {stats.pending > 0 && (
                            <p className="text-[13px] text-slate-500">{stats.pending} movimenti sono ancora «in attesa» in banca: vengono importati lo stesso e non saranno duplicati al prossimo estratto.</p>
                        )}

                        {stats.cats.length > 0 && (
                            <div>
                                <p className="section-title mb-2">Spese per categoria</p>
                                <ul className="space-y-2.5">
                                    {stats.cats.map((c, i) => {
                                        const Icon = categoryIcon(c.name);
                                        const color = PALETTE[i % PALETTE.length];
                                        const pct = stats.out > 0 ? (c.value / stats.out) * 100 : 0;
                                        return (
                                            <li key={c.name} className="flex items-center gap-3">
                                                <span className="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center" style={{ backgroundColor: `${color}1f`, color }}>
                                                    <Icon size={18} />
                                                </span>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-baseline justify-between gap-2">
                                                        <span className="text-[15px] font-semibold text-slate-800 truncate">{c.name}</span>
                                                        <span className="text-[15px] font-bold text-slate-900 shrink-0 tabular-nums">{formatEUR(c.value)}</span>
                                                    </div>
                                                    <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                                        <div className="h-full rounded-full" style={{ width: `${Math.max(2, pct)}%`, backgroundColor: color }} />
                                                    </div>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        )}
                    </section>

                    {/* Carte → chi paga (facoltativo) */}
                    {cardSuffixes.length > 0 && parents.length > 1 && (
                        <section className="soft-card space-y-3">
                            <div className="flex items-center gap-2">
                                <CreditCard size={18} className="text-slate-400" />
                                <h2 className="text-[15px] font-extrabold text-slate-900">Di chi sono le carte?</h2>
                            </div>
                            <p className="text-[13px] text-slate-500">Facoltativo: serve solo a sapere chi ha fatto la spesa. Senza scelta vale {memberName(defaultPayerId)}.</p>
                            {cardSuffixes.map(s => (
                                <div key={s} className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-bold text-slate-700 w-20">Carta …{s}</span>
                                    {parents.map(p => (
                                        <button key={p.id} type="button" onClick={() => setCardOwner(s, cardOwners[s] === p.id ? null : p.id)}
                                            className={`chip ${cardOwners[s] === p.id ? "chip-active" : ""}`}>
                                            {p.name}
                                        </button>
                                    ))}
                                </div>
                            ))}
                        </section>
                    )}

                    {/* Dettaglio (chiuso di default) */}
                    <section className="card overflow-hidden">
                        <button type="button" onClick={() => setShowDetail(v => !v)} aria-expanded={showDetail}
                            className="w-full flex items-center justify-between gap-3 px-4 min-h-14 text-left active:bg-slate-50">
                            <span className="font-bold text-slate-900">Vedi dettaglio ({rows.length})</span>
                            <ChevronDown size={20} className={`text-slate-400 transition-transform ${showDetail ? "rotate-180" : ""}`} />
                        </button>
                        {showDetail && (
                            <div className="border-t border-slate-100">
                                <p className="px-4 pt-3 text-[13px] text-slate-500">Tocca una riga solo se vuoi cambiarne la categoria.</p>
                                <ul className="divide-y divide-slate-100">
                                    {rows.map(r => (
                                        <li key={r.row.id}>
                                            <button type="button" onClick={() => setEditingId(r.row.id)}
                                                className={`w-full flex items-center gap-3 px-4 py-3 min-h-16 text-left active:bg-slate-50 ${r.include ? "" : "opacity-60"}`}>
                                                <span className="flex-1 min-w-0">
                                                    <span className="flex items-center gap-2">
                                                        <span className="font-bold text-slate-900 truncate">{r.description}</span>
                                                        {!r.row.booked && <span className="shrink-0 rounded-md bg-amber-50 px-1.5 py-0.5 text-[12px] font-bold text-amber-700">In attesa</span>}
                                                    </span>
                                                    <span className="block text-[13px] text-slate-500 truncate">
                                                        {formatDayShort(r.row.date)} · {categoryName(r.categoryId)}
                                                        {r.type === "expense" && r.beneficiaryId ? ` · per ${memberName(r.beneficiaryId)}` : ""}
                                                        {r.status === "duplicate" ? " · già presente" : !r.include ? " · escluso" : ""}
                                                    </span>
                                                </span>
                                                <span className={`font-extrabold tabular-nums shrink-0 ${r.type === "income" ? "text-emerald-600" : "text-slate-900"}`}>
                                                    {r.type === "income" ? "+" : "−"}{formatEUR(Math.abs(r.row.amount))}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </section>

                    {/* Azione principale */}
                    <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5rem)] md:bottom-4 z-10 space-y-2">
                        <button type="button" className="btn-primary w-full min-h-14 text-base shadow-lg shadow-indigo-600/20"
                            disabled={included.length === 0 || importing} onClick={() => setConfirmOpen(true)}>
                            {included.length === 0 ? "Niente di nuovo da importare" : `Importa ${included.length} moviment${included.length === 1 ? "o" : "i"}`}
                        </button>
                    </div>
                    <button type="button" onClick={reset} className="btn-secondary w-full">Annulla e scegli un altro file</button>
                </>
            )}

            {step === "done" && done && <DoneView done={done} onAgain={reset} />}

            <ConfirmSheet
                open={confirmOpen}
                title={`Importare ${included.length} moviment${included.length === 1 ? "o" : "i"}?`}
                confirmLabel="Importa"
                loading={importing}
                onCancel={() => !importing && setConfirmOpen(false)}
                onConfirm={runImport}
                message={
                    <div className="space-y-2">
                        <p>Verranno aggiunti al {jointAccount?.name ?? "conto comune"}:</p>
                        <dl className="rounded-2xl bg-slate-50 p-3 space-y-1.5">
                            <div className="flex justify-between gap-3"><dt className="text-slate-500">Uscite</dt><dd className="font-semibold text-slate-800">{formatEUR(stats.out)}</dd></div>
                            <div className="flex justify-between gap-3"><dt className="text-slate-500">Entrate</dt><dd className="font-semibold text-slate-800">{formatEUR(stats.inn)}</dd></div>
                            {stats.dup > 0 && <div className="flex justify-between gap-3"><dt className="text-slate-500">Già presenti, saltati</dt><dd className="font-semibold text-slate-800">{stats.dup}</dd></div>}
                        </dl>
                        <p className="text-[13px] text-slate-500">Le spese dal conto comune non cambiano il pareggio tra voi due.</p>
                    </div>
                }
            />

            {editing && (
                <EditRowSheet
                    key={editing.row.id}
                    row={editing}
                    categories={categoryOptions}
                    members={members}
                    sameMerchantCount={rows.filter(r => r !== editing && merchantKey(r.row.merchant).full && merchantKey(r.row.merchant).full === merchantKey(editing.row.merchant).full).length}
                    onClose={() => setEditingId(null)}
                    onSave={saveEdit}
                />
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Riepilogo del mese dopo l'import
// ---------------------------------------------------------------------------

async function buildDoneSummary(familyId: string, month: string, members: FamilyMember[], imported: number): Promise<DoneSummary> {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, m - 1, 1);
    const { data } = await supabase
        .from("transactions")
        .select(TX_SELECT)
        .eq("family_id", familyId)
        .gte("date", format(startOfMonth(d), "yyyy-MM-dd"))
        .lte("date", format(endOfMonth(d), "yyyy-MM-dd"));
    const txs = (data ?? []) as unknown as Transaction[];
    const group = selectGroupExpenses(txs, members);
    const sum = (list: Transaction[]) => list.reduce((a, t) => a + Number(t.amount), 0);
    const joint = group.filter(t => isJointAccount(t.accounts));
    const meal = group.filter(t => isMealVoucherAccount(t.accounts));
    const personal = group.filter(t => !isJointAccount(t.accounts) && !isMealVoucherAccount(t.accounts));
    const byParent = parentsOf(members).map(p => ({ id: p.id, name: p.name, value: sum(personal.filter(t => t.payer_id === p.id)) }));
    const byCat = new Map<string, number>();
    group.forEach(t => {
        const n = t.categories?.name ?? "Senza categoria";
        byCat.set(n, (byCat.get(n) ?? 0) + Number(t.amount));
    });
    return {
        month,
        imported,
        total: sum(group),
        joint: sum(joint),
        byParent,
        mealVouchers: sum(meal),
        topCategories: [...byCat.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 5),
    };
}

function DoneView({ done, onAgain }: { done: DoneSummary; onAgain: () => void }) {
    const [y, m] = done.month.split("-").map(Number);
    const label = formatMonthLabel(new Date(y, m - 1, 1));
    const parts = [
        { key: "joint", label: "Conto comune (estratto)", value: done.joint, color: PALETTE[0] },
        ...done.byParent.map((p, i) => ({ key: p.id, label: `Pagate da ${p.name} (conto personale)`, value: p.value, color: PALETTE[i + 1] })),
        ...(done.mealVouchers > 0 ? [{ key: "meal", label: "Buoni pasto", value: done.mealVouchers, color: PALETTE[4] }] : []),
    ];
    return (
        <>
            <section className="soft-card text-center space-y-1">
                <span className="mx-auto w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2"><CheckCircle2 size={30} /></span>
                <p className="text-lg font-extrabold text-slate-900">{done.imported} moviment{done.imported === 1 ? "o importato" : "i importati"}</p>
                <p className="text-sm text-slate-500">Ecco le spese di famiglia di {label.toLowerCase()}.</p>
            </section>

            <section className="soft-card space-y-4">
                <div>
                    <p className="section-title">Spese famiglia · {label}</p>
                    <p className="text-3xl font-extrabold text-slate-900 tabular-nums">{formatEUR(done.total)}</p>
                </div>
                {done.total > 0 && (
                    <div className="flex h-3 rounded-full overflow-hidden bg-slate-100">
                        {parts.filter(p => p.value > 0).map(p => (
                            <div key={p.key} style={{ width: `${(p.value / done.total) * 100}%`, backgroundColor: p.color }} />
                        ))}
                    </div>
                )}
                <ul className="space-y-2">
                    {parts.map(p => (
                        <li key={p.key} className="flex items-center gap-3">
                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                            <span className="flex-1 min-w-0 text-[15px] text-slate-700 truncate">{p.label}</span>
                            <span className="text-[15px] font-bold text-slate-900 tabular-nums">{formatEUR(p.value)}</span>
                        </li>
                    ))}
                </ul>
                {done.topCategories.length > 0 && (
                    <div>
                        <p className="section-title mb-2">Categorie principali</p>
                        <ul className="divide-y divide-slate-100">
                            {done.topCategories.map(c => {
                                const Icon = categoryIcon(c.name);
                                return (
                                    <li key={c.name} className="flex items-center gap-3 py-2.5">
                                        <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"><Icon size={18} /></span>
                                        <span className="flex-1 min-w-0 text-[15px] font-semibold text-slate-800 truncate">{c.name}</span>
                                        <span className="text-[15px] font-bold text-slate-900 tabular-nums">{formatEURCompact(c.value)}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                )}
            </section>

            <div className="grid grid-cols-2 gap-3">
                <Link href="/" className="btn-primary"><Home size={18} /> Home</Link>
                <Link href={`/transactions?month=${done.month}`} className="btn-secondary"><ListOrdered size={18} /> Movimenti</Link>
            </div>
            <button type="button" onClick={onAgain} className="w-full min-h-11 rounded-2xl text-sm font-semibold text-indigo-600 active:bg-indigo-50">
                Importa un altro estratto
            </button>
        </>
    );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
    return (
        <div className="rounded-2xl bg-slate-50 px-3 py-2.5 min-w-0">
            <p className="text-[12px] font-semibold text-slate-500 leading-tight">{label}</p>
            <p className={`text-lg font-extrabold tabular-nums truncate ${tone}`}>{value}</p>
        </div>
    );
}

// ---------------------------------------------------------------------------
// Modifica facoltativa di una riga
// ---------------------------------------------------------------------------

interface EditProps {
    row: ImportRow;
    categories: { id: string; name: string; type: TransactionType }[];
    members: FamilyMember[];
    sameMerchantCount: number;
    onClose: () => void;
    onSave: (patch: Partial<ImportRow>, applyToMerchant: boolean) => void;
}

function EditRowSheet({ row, categories, members, sameMerchantCount, onClose, onSave }: EditProps) {
    const [description, setDescription] = useState(row.description);
    const [type, setType] = useState<TransactionType>(row.type);
    const [categoryId, setCategoryId] = useState<string | null>(row.categoryId);
    const [beneficiaryId, setBeneficiaryId] = useState<string | null>(row.beneficiaryId);
    const [include, setInclude] = useState(row.include);
    const [applyAll, setApplyAll] = useState(false);

    const cats = categories.filter(c => c.type === type && (!c.name.toLowerCase().includes("giroconto") || c.id === categoryId));
    const forWhom = [
        { id: null as string | null, name: "Famiglia" },
        ...members.filter(m => m.role !== "parent").map(m => ({ id: m.id as string | null, name: m.name })),
        ...parentsOf(members).map(m => ({ id: m.id as string | null, name: m.name })),
    ];

    return (
        <Sheet open onClose={onClose} title="Modifica movimento"
            subtitle={`${formatDayLong(row.row.date)} · ${formatEUR(Math.abs(row.row.amount))}`}
            footer={
                <button type="button" className="btn-primary w-full"
                    onClick={() => onSave({ description: description.trim() || row.description, type, categoryId, beneficiaryId: type === "income" ? null : beneficiaryId, include }, applyAll)}>
                    Salva
                </button>
            }>
            <div className="space-y-5">
                <p className="text-[13px] text-slate-500 break-words">{row.row.rawText}{row.row.bankCategory ? ` · ${row.row.bankCategory}` : ""}</p>

                <div>
                    <label htmlFor="imp-desc" className="field-label">Descrizione</label>
                    <input id="imp-desc" className="field" value={description} onChange={e => setDescription(e.target.value)} />
                </div>

                <div>
                    <p className="field-label">Tipo</p>
                    <div className="flex gap-2">
                        {(["expense", "income"] as const).map(t => (
                            <button key={t} type="button" onClick={() => { setType(t); if (t !== type) setCategoryId(null); }}
                                className={`chip ${type === t ? "chip-active" : ""}`}>{t === "expense" ? "Uscita" : "Entrata"}</button>
                        ))}
                    </div>
                </div>

                <div>
                    <p className="field-label">Categoria</p>
                    <div className="flex flex-wrap gap-2">
                        {cats.map(c => {
                            const Icon = categoryIcon(c.name);
                            return (
                                <button key={c.id} type="button" onClick={() => setCategoryId(c.id)} className={`chip ${categoryId === c.id ? "chip-active" : ""}`}>
                                    <Icon size={16} /> {c.name}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {type === "expense" && (
                    <div>
                        <p className="field-label">Per chi</p>
                        <div className="flex flex-wrap gap-2">
                            {forWhom.map(w => (
                                <button key={w.id ?? "family"} type="button" onClick={() => setBeneficiaryId(w.id)}
                                    className={`chip ${beneficiaryId === w.id ? "chip-active" : ""}`}>{w.name}</button>
                            ))}
                        </div>
                    </div>
                )}

                {sameMerchantCount > 0 && (
                    <ToggleRow checked={applyAll} onChange={setApplyAll}
                        label={`Applica a tutte le righe di «${row.row.merchant}»`} hint={`Altre ${sameMerchantCount} in questo estratto`} />
                )}
                <ToggleRow checked={include} onChange={setInclude} label="Includi nell'import"
                    hint={row.status === "duplicate" ? "Sembra già presente in app" : row.row.booked ? undefined : "In attesa in banca"} />
            </div>
        </Sheet>
    );
}

function ToggleRow({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
    return (
        <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
            className="w-full flex items-center gap-3 min-h-14 rounded-2xl border border-slate-200 px-3 text-left active:bg-slate-50">
            <span className="flex-1 min-w-0">
                <span className="block font-semibold text-slate-800">{label}</span>
                {hint && <span className="block text-[13px] text-slate-500">{hint}</span>}
            </span>
            <span className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${checked ? "bg-indigo-600" : "bg-slate-300"}`}>
                <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
            </span>
        </button>
    );
}
