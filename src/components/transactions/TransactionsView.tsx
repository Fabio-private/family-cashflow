"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { endOfMonth, format } from "date-fns";
import { ReceiptText, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import type { Account, Category, FamilyMember } from "@/lib/types";
import { formatDayLong, formatEUR, parseLocalDate } from "@/lib/format";
import { KIND_LABEL, accountLabel, classify, isFamilyScope, type FamilyKind } from "@/lib/familyScope";
import { PageHeader } from "@/components/ui/PageHeader";
import { MonthSwitcher } from "@/components/ui/MonthSwitcher";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { AddTransactionModal } from "@/components/AddTransactionModal";
import { FiltersSheet } from "./FiltersSheet";
import { TransactionRow, type TxWithNames } from "./TransactionRow";
import { EMPTY_FILTERS, KINDS, countAdvancedFilters, type TxFilters, type TypeFilter } from "./filters";
import { downloadCSV } from "./helpers";

export interface TransactionsInitial {
    month?: string | null;
    category?: string | null;
    member?: string | null;
    kind?: string | null;
}

const TX_SELECT =
    "id, created_at, amount, description, type, date, category_id, payer_id, beneficiary_id, account_id, family_id, " +
    "categories(id, name, type), accounts(id, name, owner_id), " +
    "payer:family_members!payer_id(id, name), beneficiary:family_members!beneficiary_id(id, name)";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function initialMonth(m?: string | null) {
    return m && /^\d{4}-\d{2}$/.test(m) ? parseLocalDate(`${m}-01`) : new Date();
}

function initialFilters(init: TransactionsInitial): TxFilters {
    const kind = KINDS.includes(init.kind as FamilyKind) ? (init.kind as FamilyKind) : "";
    return {
        ...EMPTY_FILTERS,
        category: init.category ?? "",
        member: init.member ?? "",
        kind,
        showPersonal: kind === "personal",
    };
}

export function TransactionsView({ initial }: { initial: TransactionsInitial }) {
    const { member } = useAuth();
    const toast = useToast();
    const familyId = member?.family_id;

    const [month, setMonth] = useState<Date>(() => initialMonth(initial.month));
    const monthStr = format(month, "yyyy-MM");
    const [filters, setFilters] = useState<TxFilters>(() => initialFilters(initial));
    const [search, setSearch] = useState("");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [editing, setEditing] = useState<TxWithNames | null>(null);

    const [transactions, setTransactions] = useState<TxWithNames[]>([]);
    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
    const [reloadTick, setReloadTick] = useState(0);
    const isLoading = loadedMonth !== monthStr;

    // ---- Dati ----
    useEffect(() => {
        if (!familyId) return;
        let cancelled = false;
        const start = `${monthStr}-01`;
        const end = format(endOfMonth(parseLocalDate(start)), "yyyy-MM-dd");
        (async () => {
            const [m, c, a, t] = await Promise.all([
                supabase.from("family_members").select("*").eq("family_id", familyId).order("name"),
                supabase.from("categories").select("*").eq("family_id", familyId).order("name"),
                supabase.from("accounts").select("*").eq("family_id", familyId).order("name"),
                supabase.from("transactions").select(TX_SELECT)
                    .eq("family_id", familyId)
                    .gte("date", start).lte("date", end)
                    .order("date", { ascending: false })
                    .order("created_at", { ascending: false }),
            ]);
            if (cancelled) return;
            const err = m.error || c.error || a.error || t.error;
            if (err) toast("Errore nel caricamento: " + err.message, "error");
            setMembers((m.data ?? []) as FamilyMember[]);
            setCategories((c.data ?? []) as Category[]);
            setAccounts((a.data ?? []) as Account[]);
            setTransactions((t.data ?? []) as unknown as TxWithNames[]);
            setLoadedMonth(monthStr);
        })();
        return () => { cancelled = true; };
    }, [familyId, monthStr, reloadTick, toast]);

    useEffect(() => {
        const reload = () => setReloadTick(n => n + 1);
        window.addEventListener("transactions-changed", reload);
        return () => window.removeEventListener("transactions-changed", reload);
    }, []);

    // ---- Filtri ----
    const patchFilters = useCallback((p: Partial<TxFilters>) => setFilters(f => ({ ...f, ...p })), []);
    const resetFilters = () => { setFilters(EMPTY_FILTERS); setSearch(""); };

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return transactions.filter(t => {
            if (!filters.showPersonal && !isFamilyScope(t, members)) return false;
            if (filters.kind && classify(t, members) !== filters.kind) return false;
            if (filters.type !== "all" && t.type !== filters.type) return false;
            if (filters.payer && t.payer_id !== filters.payer) return false;
            if (filters.beneficiary === "family" && t.beneficiary_id) return false;
            if (filters.beneficiary && filters.beneficiary !== "family" && t.beneficiary_id !== filters.beneficiary) return false;
            if (filters.category && t.category_id !== filters.category) return false;
            if (filters.account && t.account_id !== filters.account) return false;
            if (filters.member && t.payer_id !== filters.member && t.beneficiary_id !== filters.member) return false;
            if (q) {
                const hay = [t.description, t.categories?.name, t.payer?.name, t.beneficiary?.name ?? "famiglia", accountLabel(t.accounts), String(t.amount).replace(".", ",")]
                    .join(" ").toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [transactions, members, filters, search]);

    const totals = useMemo(() => filtered.reduce(
        (acc, t) => {
            if (t.type === "income") acc.income += Number(t.amount);
            else acc.expense += Number(t.amount);
            return acc;
        },
        { income: 0, expense: 0 },
    ), [filtered]);

    const days = useMemo(() => {
        const map = new Map<string, { items: TxWithNames[]; expense: number; income: number }>();
        for (const t of filtered) {
            const d = map.get(t.date) ?? { items: [], expense: 0, income: 0 };
            d.items.push(t);
            if (t.type === "income") d.income += Number(t.amount);
            else d.expense += Number(t.amount);
            map.set(t.date, d);
        }
        // Giorni dal più recente: non dipendiamo dall'ordinamento del server.
        return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    }, [filtered]);

    const advancedCount = countAdvancedFilters(filters);
    const nameOf = (id: string) => members.find(m => m.id === id)?.name ?? "…";

    /** Chip rimovibili dei filtri avanzati attivi, mostrate accanto a Tutti/Spese/Entrate. */
    const activeChips: { key: string; label: string; clear: () => void }[] = [];
    if (filters.member) activeChips.push({ key: "member", label: nameOf(filters.member), clear: () => patchFilters({ member: "" }) });
    if (filters.kind) activeChips.push({ key: "kind", label: KIND_LABEL[filters.kind], clear: () => patchFilters({ kind: "", showPersonal: filters.kind === "personal" ? false : filters.showPersonal }) });
    if (filters.category) activeChips.push({ key: "category", label: categories.find(c => c.id === filters.category)?.name ?? "Categoria", clear: () => patchFilters({ category: "" }) });
    if (filters.payer) activeChips.push({ key: "payer", label: `Paga ${nameOf(filters.payer)}`, clear: () => patchFilters({ payer: "" }) });
    if (filters.beneficiary) activeChips.push({ key: "beneficiary", label: `Per ${filters.beneficiary === "family" ? "Famiglia" : nameOf(filters.beneficiary)}`, clear: () => patchFilters({ beneficiary: "" }) });
    if (filters.account) activeChips.push({ key: "account", label: accountLabel(accounts.find(a => a.id === filters.account)), clear: () => patchFilters({ account: "" }) });
    if (filters.showPersonal && filters.kind !== "personal") activeChips.push({ key: "personal", label: "Anche personali", clear: () => patchFilters({ showPersonal: false }) });

    const exportCSV = () => {
        const rows: (string | number)[][] = [["Data", "Tipo", "Descrizione", "Categoria", "Chi paga", "Per chi", "Conto", "Ambito", "Importo"]];
        for (const t of filtered) {
            const signed = t.type === "income" ? Number(t.amount) : -Number(t.amount);
            rows.push([
                t.date,
                t.type === "income" ? "Entrata" : "Spesa",
                t.description ?? "",
                t.categories?.name ?? "Altro",
                t.payer?.name ?? "",
                t.beneficiary?.name ?? "Famiglia",
                accountLabel(t.accounts),
                KIND_LABEL[classify(t, members)],
                signed.toFixed(2).replace(".", ","),
            ]);
        }
        downloadCSV(`movimenti-${monthStr}.csv`, rows);
        toast(`Esportati ${filtered.length} movimenti`, "success");
    };

    const typeChips: { v: TypeFilter; label: string }[] = [
        { v: "all", label: "Tutti" },
        { v: "expense", label: "Spese" },
        { v: "income", label: "Entrate" },
    ];
    const hasAnyFilter = advancedCount > 0 || filters.type !== "all" || !!search.trim();

    return (
        <div className="max-w-3xl mx-auto">
            <PageHeader
                title="Movimenti"
                subtitle="Spese e entrate di famiglia"
                action={
                    <button
                        type="button"
                        aria-label="Aggiungi movimento"
                        onClick={() => window.dispatchEvent(new CustomEvent("open-add-transaction"))}
                        className="tap-target w-12 h-12 rounded-2xl bg-indigo-600 text-white shadow-sm active:scale-95"
                    >
                        <Plus size={24} />
                    </button>
                }
            />

            <MonthSwitcher value={month} onChange={setMonth} className="mb-3" />

            {/* Ricerca + filtri */}
            <div className="flex gap-2 mb-3">
                <div className="relative flex-1">
                    <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                        type="search"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Cerca descrizione, categoria, persona…"
                        enterKeyHint="search"
                        className="field pl-11 pr-11 bg-white text-[15px]"
                        aria-label="Cerca movimenti"
                    />
                    {search && (
                        <button type="button" onClick={() => setSearch("")} aria-label="Cancella ricerca"
                            className="tap-target absolute right-0.5 top-1/2 -translate-y-1/2 rounded-full text-slate-400">
                            <X size={18} />
                        </button>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => setFiltersOpen(true)}
                    className={`relative shrink-0 inline-flex items-center gap-2 min-h-12 px-4 rounded-2xl border font-bold text-[15px] ${advancedCount ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-700"}`}
                >
                    <SlidersHorizontal size={18} />
                    Filtri
                    {advancedCount > 0 && (
                        <span className="min-w-6 h-6 px-1.5 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">{advancedCount}</span>
                    )}
                </button>
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0 mb-4">
                {typeChips.map(c => (
                    <button key={c.v} type="button" aria-pressed={filters.type === c.v}
                        onClick={() => patchFilters({ type: c.v })}
                        className={`chip min-h-11 ${filters.type === c.v ? "chip-active" : ""}`}>
                        {c.label}
                    </button>
                ))}
                {activeChips.map(c => (
                    <button key={c.key} type="button" onClick={c.clear} aria-label={`Rimuovi filtro ${c.label}`}
                        className="chip min-h-11 border-indigo-200 bg-indigo-50 text-indigo-700">
                        {c.label} <X size={14} />
                    </button>
                ))}
            </div>

            {/* Riepilogo */}
            <div className="grid grid-cols-2 gap-3 mb-5">
                <div className="soft-card md:p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Spese</p>
                    {isLoading ? <Skeleton className="h-7 w-24 mt-1" /> : (
                        <p className="text-xl font-extrabold text-rose-600 tabular-nums mt-0.5">{formatEUR(totals.expense)}</p>
                    )}
                </div>
                <div className="soft-card md:p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Entrate</p>
                    {isLoading ? <Skeleton className="h-7 w-24 mt-1" /> : (
                        <p className="text-xl font-extrabold text-emerald-600 tabular-nums mt-0.5">{formatEUR(totals.income)}</p>
                    )}
                </div>
            </div>

            {/* Lista */}
            {isLoading ? (
                <div className="space-y-3">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-16" />
                    <Skeleton className="h-16" />
                    <Skeleton className="h-5 w-32 mt-4" />
                    <Skeleton className="h-16" />
                </div>
            ) : days.length === 0 ? (
                <div className="card">
                    <EmptyState
                        icon={ReceiptText}
                        title={hasAnyFilter ? "Nessun movimento con questi filtri" : "Nessun movimento questo mese"}
                        text={hasAnyFilter ? "Prova a cambiare ricerca o filtri." : "Aggiungi la prima spesa di famiglia con il pulsante +."}
                        action={hasAnyFilter
                            ? <button type="button" onClick={resetFilters} className="btn-secondary">Azzera filtri</button>
                            : <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("open-add-transaction"))} className="btn-primary"><Plus size={18} /> Aggiungi</button>}
                    />
                </div>
            ) : (
                <div className="space-y-5">
                    {days.map(([day, d]) => (
                        <section key={day} aria-label={formatDayLong(day)}>
                            <div className="flex items-baseline justify-between gap-2 px-1 mb-2">
                                <h2 className="text-sm font-bold text-slate-700">{capitalize(formatDayLong(day))}</h2>
                                <p className="text-sm font-semibold tabular-nums text-slate-500">
                                    {d.expense > 0 && <span>−{formatEUR(d.expense)}</span>}
                                    {d.expense > 0 && d.income > 0 && <span className="mx-1">·</span>}
                                    {d.income > 0 && <span className="text-emerald-600">+{formatEUR(d.income)}</span>}
                                </p>
                            </div>
                            <div className="card overflow-hidden divide-y divide-slate-100">
                                {d.items.map(t => (
                                    <TransactionRow
                                        key={t.id}
                                        tx={t}
                                        personal={filters.showPersonal && !isFamilyScope(t, members)}
                                        onOpen={setEditing}
                                    />
                                ))}
                            </div>
                        </section>
                    ))}
                    <p className="text-center text-xs text-slate-400 pt-1 pb-4">
                        {filtered.length} movimenti{!filters.showPersonal && " · solo famiglia"}
                    </p>
                </div>
            )}

            <FiltersSheet
                open={filtersOpen}
                onClose={() => setFiltersOpen(false)}
                filters={filters}
                onChange={patchFilters}
                onReset={resetFilters}
                onExport={exportCSV}
                resultCount={filtered.length}
                members={members}
                categories={categories}
                accounts={accounts}
            />

            {editing && (
                <AddTransactionModal
                    key={editing.id}
                    transactionToEdit={editing}
                    onClose={() => setEditing(null)}
                    onSuccess={() => setEditing(null)}
                />
            )}
        </div>
    );
}

