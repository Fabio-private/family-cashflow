"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { format, subDays } from "date-fns";
import { AlertTriangle, Repeat, Search, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Account, Category, FamilyMember, Transaction, TransactionType } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { Sheet, ConfirmSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { formatEUR, todayISO } from "@/lib/format";
import { accountLabel, classify, isJointAccount, isMealVoucherAccount, parentsOf } from "@/lib/familyScope";
import {
    amountToInput,
    derivePayer,
    isGiroCategory,
    parseAmount,
    sanitizeAmountInput,
    sortAccounts,
} from "@/components/transactions/helpers";

interface AddTransactionModalProps {
    onClose: () => void;
    onSuccess: () => void;
    initialIsRecurring?: boolean;
    transactionToEdit?: Transaction | null;
}

type HistoryRow = Pick<Transaction, "description" | "amount" | "type" | "category_id" | "account_id" | "beneficiary_id" | "payer_id" | "date">;

const QUOTA_DESCRIPTION = "Quota Mensile Fideuram";
const CATS_COLLAPSED = 8;
const errMsg = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "errore sconosciuto");

/**
 * Inserimento / modifica rapida di un movimento (bottom sheet mobile).
 * Edit vero solo se transactionToEdit ha un id; senza id i valori sono solo precompilati (es. riconciliazione).
 */
export function AddTransactionModal({ onClose, onSuccess, initialIsRecurring = false, transactionToEdit }: AddTransactionModalProps) {
    const { member } = useAuth();
    const toast = useToast();
    const initialRef = useRef(transactionToEdit ?? null);
    const prefill = initialRef.current;
    const isEditMode = !!prefill?.id;

    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [history, setHistory] = useState<HistoryRow[]>([]);
    const [loaded, setLoaded] = useState(false);

    const [type, setType] = useState<TransactionType>(prefill?.type ?? "expense");
    const [amount, setAmount] = useState(amountToInput(prefill?.amount));
    const [amountError, setAmountError] = useState(false);
    const [description, setDescription] = useState(prefill?.description ?? "");
    const [beneficiaryId, setBeneficiaryId] = useState(prefill?.beneficiary_id ?? "");
    const [accountId, setAccountId] = useState(prefill?.account_id ?? "");
    const [payerId, setPayerId] = useState(prefill?.payer_id || member?.id || "");
    const [categoryId, setCategoryId] = useState(prefill?.category_id ?? "");
    const [date, setDate] = useState(prefill?.date || todayISO());
    const [isRecurring, setIsRecurring] = useState(!isEditMode && initialIsRecurring && (prefill?.type ?? "expense") === "expense");
    const [quotaMode, setQuotaMode] = useState(false);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [showAllCats, setShowAllCats] = useState(false);
    const [saving, setSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    // ---- Caricamento dati ----
    useEffect(() => {
        const familyId = member?.family_id;
        const activeId = member?.id;
        if (!familyId) return;
        let cancelled = false;
        (async () => {
            const [m, c, a, h] = await Promise.all([
                supabase.from("family_members").select("*").eq("family_id", familyId).order("name"),
                supabase.from("categories").select("*").eq("family_id", familyId).order("name"),
                supabase.from("accounts").select("*").eq("family_id", familyId).order("name"),
                supabase.from("transactions")
                    .select("description, amount, type, category_id, account_id, beneficiary_id, payer_id, date")
                    .eq("family_id", familyId)
                    .order("created_at", { ascending: false })
                    .limit(300),
            ]);
            if (cancelled) return;
            const err = m.error || c.error || a.error || h.error;
            if (err) toast("Impossibile caricare i dati: " + err.message, "error");

            const mems = (m.data ?? []) as FamilyMember[];
            const accs = (a.data ?? []) as Account[];
            const hist = (h.data ?? []) as HistoryRow[];
            setMembers(mems);
            setCategories((c.data ?? []) as Category[]);
            setAccounts(accs);
            setHistory(hist);

            const init = initialRef.current;
            if (!init?.account_id) {
                // Default: l'ultimo conto usato da questo profilo, altrimenti il conto comune.
                const lastOwn = hist.find(t => t.payer_id === activeId && t.type === (init?.type ?? "expense") && accs.some(x => x.id === t.account_id));
                const acc = accs.find(x => x.id === lastOwn?.account_id) ?? accs.find(isJointAccount) ?? accs[0];
                if (acc) {
                    setAccountId(acc.id);
                    setPayerId(derivePayer(acc, mems, activeId));
                }
            } else if (!init.payer_id) {
                const acc = accs.find(x => x.id === init.account_id);
                setPayerId(derivePayer(acc, mems, activeId));
            }
            setLoaded(true);
        })();
        return () => { cancelled = true; };
    }, [member?.family_id, member?.id, toast]);

    // ---- Derivati ----
    const parents = useMemo(() => parentsOf(members), [members]);
    const dependents = useMemo(() => members.filter(m => m.role !== "parent"), [members]);
    const sortedAccounts = useMemo(() => sortAccounts(accounts), [accounts]);
    const selectedAccount = accounts.find(a => a.id === accountId);
    const selectedCategory = categories.find(c => c.id === categoryId);
    const payer = members.find(m => m.id === payerId);
    const nameOf = (id: string | null | undefined) => members.find(m => m.id === id)?.name ?? "";

    const usage = useMemo(() => {
        const map = new Map<string, number>();
        history.forEach(t => t.category_id && map.set(t.category_id, (map.get(t.category_id) ?? 0) + 1));
        return map;
    }, [history]);

    const categoryChoices = useMemo(() => {
        const list = categories
            .filter(c => c.type === type && (!isGiroCategory(c) || c.id === categoryId))
            .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.name.localeCompare(b.name));
        const altro = list.find(c => c.name.trim().toLowerCase() === "altro");
        return { list: list.filter(c => c !== altro), altro };
    }, [categories, type, categoryId, usage]);

    const visibleCategories = useMemo(() => {
        const { list } = categoryChoices;
        if (showAllCats || list.length <= CATS_COLLAPSED) return list;
        const top = list.slice(0, CATS_COLLAPSED);
        const sel = list.find(c => c.id === categoryId);
        return sel && !top.includes(sel) ? [...top, sel] : top;
    }, [categoryChoices, showAllCats, categoryId]);

    const suggestions = useMemo(() => {
        const q = description.trim().toLowerCase();
        if (isEditMode || q.length < 2) return [];
        const seen = new Set<string>();
        const out: HistoryRow[] = [];
        for (const t of history) {
            const d = t.description?.trim();
            if (!d) continue;
            const key = d.toLowerCase();
            if (!key.includes(q) || seen.has(key)) continue;
            seen.add(key);
            out.push(t);
            if (out.length >= 5) break;
        }
        return out;
    }, [description, history, isEditMode]);

    /** Combinazione fuori dallo scope famiglia (spesa per sé da conto personale, entrata su conto personale). */
    const isPersonal = useMemo(() => {
        if (!loaded || !selectedAccount) return false;
        const fake = {
            type,
            payer_id: payerId,
            beneficiary_id: beneficiaryId || null,
            description,
            accounts: selectedAccount,
            categories: selectedCategory,
        } as unknown as Transaction;
        return classify(fake, members) === "personal";
    }, [loaded, type, payerId, beneficiaryId, description, selectedAccount, selectedCategory, members]);

    const showPayerChips = !!selectedAccount && isJointAccount(selectedAccount) && parents.length > 1;
    const showBeneficiary = type === "expense" || !!beneficiaryId;
    const otherAdults = parents.filter(p => p.id !== payerId);
    const selfBeneficiary = beneficiaryId && beneficiaryId === payerId ? members.find(m => m.id === beneficiaryId) : undefined;
    const extraBeneficiary = beneficiaryId && !selfBeneficiary && !dependents.some(d => d.id === beneficiaryId) && !otherAdults.some(p => p.id === beneficiaryId)
        ? members.find(m => m.id === beneficiaryId) : undefined;

    // ---- Azioni ----
    const changeType = (t: TransactionType) => {
        if (t === type) return;
        setType(t);
        setQuotaMode(false);
        if (selectedCategory && selectedCategory.type !== t) setCategoryId("");
        if (t === "income") {
            setBeneficiaryId("");
            setIsRecurring(false);
        }
    };

    const chooseAccount = (acc: Account) => {
        setAccountId(acc.id);
        setPayerId(derivePayer(acc, members, isJointAccount(acc) && parents.some(p => p.id === payerId) ? payerId : member?.id));
    };

    const applySuggestion = (h: HistoryRow) => {
        setDescription(h.description ?? "");
        setType(h.type);
        setCategoryId(h.category_id ?? "");
        const acc = accounts.find(a => a.id === h.account_id);
        if (acc) {
            setAccountId(acc.id);
            setPayerId(derivePayer(acc, members, member?.id));
        }
        setBeneficiaryId(h.beneficiary_id ?? "");
        setAmount(amountToInput(h.amount));
        setAmountError(false);
        setQuotaMode(false);
        if (h.type === "income") setIsRecurring(false);
        setShowSuggestions(false);
    };

    const applyQuickIncome = (kind: "quota" | "assegno" | "rimborso") => {
        setType("income");
        setBeneficiaryId("");
        setIsRecurring(false);
        const joint = accounts.find(isJointAccount);
        if (joint) {
            setAccountId(joint.id);
            setPayerId(derivePayer(joint, members, parents.some(p => p.id === payerId) ? payerId : member?.id));
        }
        const incomeCat = (re: RegExp) => categories.find(c => c.type === "income" && re.test(c.name.toLowerCase()));
        if (kind === "quota") {
            setAmount("600");
            setAmountError(false);
            setDescription(QUOTA_DESCRIPTION);
            setCategoryId(incomeCat(/giroconto/)?.id ?? "");
            setQuotaMode(true);
        } else if (kind === "assegno") {
            setDescription("Assegno unico INPS");
            setCategoryId(incomeCat(/assegno|inps|bonus/)?.id ?? "");
            setQuotaMode(false);
        } else {
            setDescription("Rimborso");
            setCategoryId(incomeCat(/rimbors/)?.id ?? "");
            setQuotaMode(false);
        }
    };

    const handleSave = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (saving) return;
        const value = parseAmount(amount);
        if (!(value > 0)) {
            setAmountError(true);
            toast("Inserisci un importo maggiore di zero", "error");
            return;
        }
        const familyId = member?.family_id;
        if (!familyId) return toast("Profilo non selezionato", "error");
        if (!accountId) return toast("Scegli il conto", "error");
        if (!payerId) return toast("Scegli chi paga", "error");
        if (!date) return toast("Scegli la data", "error");

        const amountValue = Math.round(value * 100) / 100;
        const catId = categoryId || categoryChoices.altro?.id || null;
        const catName = categories.find(c => c.id === catId)?.name;
        const row = {
            amount: amountValue,
            description: description.trim() || catName || (type === "income" ? "Entrata" : "Spesa"),
            type,
            category_id: catId,
            payer_id: payerId,
            beneficiary_id: beneficiaryId || null,
            account_id: accountId,
            date,
        };

        setSaving(true);
        try {
            if (isEditMode && prefill) {
                const { error } = await supabase.from("transactions").update(row).eq("id", prefill.id);
                if (error) throw error;
                toast("Movimento aggiornato", "success");
            } else {
                const rows: (typeof row & { family_id: string })[] = [{ ...row, family_id: familyId }];
                const isQuota = type === "income" && isJointAccount(selectedAccount) && (quotaMode || isGiroCategory(selectedCategory));
                if (isQuota) {
                    // Giroconto: la quota esce dal conto personale di chi la versa.
                    const personal = accounts.find(a => a.owner_id === payerId && !isMealVoucherAccount(a));
                    const giroExpense = categories.find(c => c.type === "expense" && isGiroCategory(c));
                    if (personal && giroExpense) {
                        rows.push({
                            ...row,
                            description: `Uscita Quota: ${row.description}`,
                            type: "expense",
                            category_id: giroExpense.id,
                            beneficiary_id: null,
                            account_id: personal.id,
                            family_id: familyId,
                        });
                    } else {
                        toast("Quota registrata solo sul conto comune (manca il conto personale o la categoria Giroconto)", "info");
                    }
                }
                const { error } = await supabase.from("transactions").insert(rows);
                if (error) throw error;

                if (isRecurring && type === "expense") {
                    const { error: fxErr } = await supabase.from("fixed_items").insert({
                        ...row,
                        family_id: familyId,
                        frequency: "monthly",
                        active: true,
                        next_generation_date: date,
                    });
                    if (fxErr) toast("Movimento salvato, ma la ricorrenza non è stata creata: " + fxErr.message, "error");
                }
                toast(isQuota ? "Quota registrata" : "Movimento salvato", "success");
            }
            window.dispatchEvent(new CustomEvent("transactions-changed"));
            onSuccess();
            onClose();
        } catch (err) {
            toast("Errore nel salvataggio: " + errMsg(err), "error");
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!prefill?.id) return;
        setDeleting(true);
        const { error } = await supabase.from("transactions").delete().eq("id", prefill.id);
        setDeleting(false);
        if (error) {
            toast("Impossibile eliminare: " + error.message, "error");
            return;
        }
        setConfirmDelete(false);
        toast("Movimento eliminato", "success");
        window.dispatchEvent(new CustomEvent("transactions-changed"));
        onSuccess();
        onClose();
    };

    // ---- UI ----
    const yesterday = format(subDays(new Date(), 1), "yyyy-MM-dd");
    const today = todayISO();
    const chip = (active: boolean, extra = "") => `chip min-h-11 ${active ? "chip-active" : ""} ${extra}`;

    const footer = (
        <div className="flex gap-3">
            {isEditMode && (
                <button type="button" onClick={() => setConfirmDelete(true)} disabled={saving}
                    className="btn-secondary text-rose-600 px-4" aria-label="Elimina movimento">
                    <Trash2 size={18} /> Elimina
                </button>
            )}
            <button type="submit" form="tx-form" disabled={saving || !loaded}
                className={`btn-primary flex-1 ${type === "income" ? "bg-emerald-600 hover:bg-emerald-700" : ""}`}>
                {saving ? "Salvataggio…" : isEditMode ? "Salva modifiche" : "Salva"}
            </button>
        </div>
    );

    return (
        <>
            <Sheet open onClose={onClose} title={isEditMode ? "Modifica movimento" : "Nuovo movimento"} footer={footer}>
                <form id="tx-form" onSubmit={handleSave} className="space-y-5 pt-1" noValidate>
                    {/* Tipo */}
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-2xl" role="radiogroup" aria-label="Tipo di movimento">
                        <button type="button" role="radio" aria-checked={type === "expense"} onClick={() => changeType("expense")}
                            className={`min-h-11 rounded-xl text-[15px] font-bold flex items-center justify-center gap-2 transition ${type === "expense" ? "bg-white text-rose-600 shadow-sm" : "text-slate-500"}`}>
                            <TrendingDown size={18} /> Spesa
                        </button>
                        <button type="button" role="radio" aria-checked={type === "income"} onClick={() => changeType("income")}
                            className={`min-h-11 rounded-xl text-[15px] font-bold flex items-center justify-center gap-2 transition ${type === "income" ? "bg-white text-emerald-600 shadow-sm" : "text-slate-500"}`}>
                            <TrendingUp size={18} /> Entrata
                        </button>
                    </div>

                    {/* Scorciatoie entrate */}
                    {type === "income" && !isEditMode && (
                        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5">
                            <button type="button" onClick={() => applyQuickIncome("quota")} className={chip(quotaMode)}>Quota 600 €</button>
                            <button type="button" onClick={() => applyQuickIncome("assegno")} className={chip(false)}>Assegno unico / INPS</button>
                            <button type="button" onClick={() => applyQuickIncome("rimborso")} className={chip(false)}>Rimborso</button>
                        </div>
                    )}

                    {/* Importo */}
                    <div>
                        <label htmlFor="tx-amount" className="field-label">Importo</label>
                        <div className={`flex items-center gap-2 rounded-2xl border px-4 bg-slate-50 focus-within:bg-white focus-within:ring-4 transition ${amountError ? "border-rose-400 focus-within:ring-rose-100" : "border-slate-200 focus-within:border-indigo-400 focus-within:ring-indigo-100"}`}>
                            <span className="text-3xl font-extrabold text-slate-400">€</span>
                            <input
                                id="tx-amount"
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                enterKeyHint="next"
                                autoFocus={!isEditMode}
                                placeholder="0,00"
                                value={amount}
                                onChange={e => { setAmount(sanitizeAmountInput(e.target.value)); setAmountError(false); }}
                                aria-invalid={amountError}
                                className={`w-full min-w-0 bg-transparent py-4 text-4xl font-extrabold tracking-tight outline-none placeholder:text-slate-300 ${type === "income" ? "text-emerald-700" : "text-slate-900"}`}
                            />
                        </div>
                        {amountError && <p className="text-sm font-semibold text-rose-600 mt-1.5">L&apos;importo deve essere maggiore di zero.</p>}
                    </div>

                    {/* Descrizione + suggerimenti */}
                    <div>
                        <label htmlFor="tx-desc" className="field-label">Descrizione</label>
                        <input
                            id="tx-desc"
                            type="text"
                            autoComplete="off"
                            enterKeyHint="done"
                            value={description}
                            placeholder={type === "income" ? "Es. Assegno unico" : "Es. Spesa Esselunga"}
                            onChange={e => { setDescription(e.target.value); setShowSuggestions(true); setQuotaMode(false); }}
                            onFocus={() => setShowSuggestions(true)}
                            className="field"
                        />
                        {showSuggestions && suggestions.length > 0 && (
                            <ul className="mt-2 rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden bg-white">
                                {suggestions.map(s => (
                                    <li key={s.description}>
                                        <button type="button" onClick={() => applySuggestion(s)}
                                            className="w-full min-h-12 flex items-center gap-3 px-4 py-2 text-left active:bg-slate-50">
                                            <Search size={16} className="text-slate-400 shrink-0" />
                                            <span className="flex-1 min-w-0">
                                                <span className="block text-[15px] font-semibold text-slate-800 truncate">{s.description}</span>
                                                <span className="block text-xs text-slate-500 truncate">
                                                    {[categories.find(c => c.id === s.category_id)?.name, accountLabel(accounts.find(a => a.id === s.account_id)), s.beneficiary_id ? nameOf(s.beneficiary_id) : "Famiglia"].filter(Boolean).join(" · ")}
                                                </span>
                                            </span>
                                            <span className={`text-sm font-bold shrink-0 ${s.type === "income" ? "text-emerald-600" : "text-slate-700"}`}>{formatEUR(s.amount)}</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    {/* Per chi */}
                    {showBeneficiary && (
                        <div>
                            <p className="field-label">Per chi?</p>
                            <div className="flex flex-wrap gap-2">
                                <button type="button" onClick={() => setBeneficiaryId("")} className={chip(!beneficiaryId)}>Famiglia</button>
                                {dependents.map(d => (
                                    <button key={d.id} type="button" onClick={() => setBeneficiaryId(d.id)} className={chip(beneficiaryId === d.id)}>{d.name}</button>
                                ))}
                                {otherAdults.map(p => (
                                    <button key={p.id} type="button" onClick={() => setBeneficiaryId(p.id)} className={chip(beneficiaryId === p.id)}>{p.name}</button>
                                ))}
                                {selfBeneficiary && (
                                    <button type="button" className={chip(true)} aria-pressed="true">{selfBeneficiary.name} (sé stesso)</button>
                                )}
                                {extraBeneficiary && (
                                    <button type="button" className={chip(true)} aria-pressed="true">{extraBeneficiary.name}</button>
                                )}
                            </div>
                            {payer && beneficiaryId && otherAdults.some(p => p.id === beneficiaryId) && (
                                <p className="text-sm text-slate-500 mt-2">{payer.name} paga per {nameOf(beneficiaryId)}: entra nei pareggi.</p>
                            )}
                        </div>
                    )}

                    {/* Conto / chi paga */}
                    <div>
                        <p className="field-label">{type === "income" ? "Su quale conto?" : "Da quale conto?"}</p>
                        <div className="flex flex-wrap gap-2">
                            {sortedAccounts.map(a => (
                                <button key={a.id} type="button" onClick={() => chooseAccount(a)} className={chip(accountId === a.id)}>{accountLabel(a)}</button>
                            ))}
                            {!loaded && <span className="text-sm text-slate-400 py-2">Caricamento…</span>}
                        </div>
                        {showPayerChips ? (
                            <div className="mt-3">
                                <p className="field-label">{type === "income" ? "Chi versa?" : "Chi paga?"}</p>
                                <div className="flex flex-wrap gap-2">
                                    {parents.map(p => (
                                        <button key={p.id} type="button" onClick={() => setPayerId(p.id)} className={chip(payerId === p.id)}>{p.name}</button>
                                    ))}
                                </div>
                            </div>
                        ) : payer && (
                            <p className="text-sm text-slate-500 mt-2">{type === "income" ? "Intestatario" : "Paga"}: <span className="font-semibold text-slate-700">{payer.name}</span></p>
                        )}
                    </div>

                    {isPersonal && (
                        <div className="flex gap-3 rounded-2xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
                            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                            <p>
                                {type === "income"
                                    ? "Le entrate su un conto personale non rientrano nei conti di famiglia. Per la quota o l'assegno unico scegli il conto comune."
                                    : `Sembra una spesa personale di ${payer?.name ?? "un adulto"}: verrà salvata ma non comparirà nei conti di famiglia.`}
                            </p>
                        </div>
                    )}

                    {/* Categoria */}
                    <div>
                        <p className="field-label">Categoria</p>
                        <div className="flex flex-wrap gap-2">
                            {visibleCategories.map(c => (
                                <button key={c.id} type="button" onClick={() => setCategoryId(c.id)} className={chip(categoryId === c.id)}>{c.name}</button>
                            ))}
                            <button type="button"
                                onClick={() => setCategoryId(categoryChoices.altro?.id ?? "")}
                                className={chip(!categoryId || categoryId === categoryChoices.altro?.id)}>
                                Altro
                            </button>
                            {categoryChoices.list.length > CATS_COLLAPSED && (
                                <button type="button" onClick={() => setShowAllCats(v => !v)} className="chip min-h-11 border-dashed text-indigo-600">
                                    {showAllCats ? "Meno" : `Tutte (${categoryChoices.list.length})`}
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Data */}
                    <div>
                        <p className="field-label">Data</p>
                        <div className="flex gap-2 items-center">
                            <button type="button" onClick={() => setDate(today)} className={chip(date === today)}>Oggi</button>
                            <button type="button" onClick={() => setDate(yesterday)} className={chip(date === yesterday)}>Ieri</button>
                            <input type="date" aria-label="Data" value={date} onChange={e => setDate(e.target.value)}
                                className="field flex-1 min-w-0 min-h-11 text-[15px]" />
                        </div>
                    </div>

                    {/* Ricorrente */}
                    {type === "expense" && !isEditMode && (
                        <label className="flex items-center gap-3 min-h-14 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 cursor-pointer">
                            <Repeat size={20} className="text-slate-500 shrink-0" />
                            <span className="flex-1">
                                <span className="block text-[15px] font-bold text-slate-800">Ripeti ogni mese</span>
                                <span className="block text-xs text-slate-500">La salvo anche come spesa ricorrente.</span>
                            </span>
                            <input type="checkbox" className="sr-only peer" checked={isRecurring} onChange={e => setIsRecurring(e.target.checked)} />
                            <span aria-hidden className="relative w-12 h-7 rounded-full bg-slate-300 peer-checked:bg-indigo-600 transition after:absolute after:top-1 after:left-1 after:w-5 after:h-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
                        </label>
                    )}
                </form>
            </Sheet>

            <ConfirmSheet
                open={confirmDelete}
                title="Eliminare il movimento?"
                message={prefill ? `${prefill.description || "Movimento"} · ${formatEUR(prefill.amount)}. L'operazione non si può annullare.` : undefined}
                confirmLabel="Elimina"
                danger
                loading={deleting}
                onConfirm={handleDelete}
                onCancel={() => setConfirmDelete(false)}
            />
        </>
    );
}
