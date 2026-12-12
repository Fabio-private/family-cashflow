"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { format, startOfMonth, endOfMonth, getDaysInMonth } from "date-fns";
import { Plus, Repeat, CalendarDays, ChevronRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import type { Account, Category, FamilyMember, FixedItem, Transaction } from "@/lib/types";
import { isFamilyScope, accountLabel } from "@/lib/familyScope";
import { formatEUR, formatDayLong, parseLocalDate, monthKey } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { MonthSwitcher } from "@/components/ui/MonthSwitcher";
import { Sheet } from "@/components/ui/Sheet";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";
import { AddTransactionModal } from "@/components/AddTransactionModal";
import { MovementCard, memberName } from "@/components/member/MovementCard";
import { RecurringEditSheet, recurringDay } from "@/components/recurring/RecurringEditSheet";
import { MonthCalendar, type DayInfo } from "@/components/recurring/MonthCalendar";

const isQuotaLike = (item: FixedItem, cats: Category[]) =>
    item.type === "income" || !!cats.find(c => c.id === item.category_id)?.name?.toLowerCase().includes("giroconto");

/** Importo mensile equivalente (le annuali pesano 1/12). */
const monthlyAmount = (i: FixedItem) => Number(i.amount) / (i.frequency === "yearly" ? 12 : 1);

/** Giorno (yyyy-MM-dd) in cui la ricorrente cade nel mese dato, o null se non cade. */
function dueDateIn(item: FixedItem, month: Date): string | null {
    if (item.frequency === "yearly") {
        const anchor = item.next_generation_date ? parseLocalDate(item.next_generation_date) : null;
        if (!anchor || isNaN(anchor.getTime()) || anchor.getMonth() !== month.getMonth()) return null;
    }
    const d = Math.min(recurringDay(item), getDaysInMonth(month));
    return format(new Date(month.getFullYear(), month.getMonth(), d), "yyyy-MM-dd");
}

export default function CalendarPage() {
    const { member } = useAuth();
    const [month, setMonth] = useState(new Date());
    const [items, setItems] = useState<FixedItem[]>([]);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [editing, setEditing] = useState<FixedItem | null>(null);
    const [selectedDay, setSelectedDay] = useState<string | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);

    const familyId = member?.family_id;

    const fetchData = useCallback(async () => {
        if (!familyId) return;
        setIsLoading(true);
        const [fx, tx, mem, acc, cat] = await Promise.all([
            supabase.from("fixed_items").select("*").eq("family_id", familyId).eq("active", true),
            supabase
                .from("transactions")
                .select("*, categories(name), accounts(name, owner_id)")
                .eq("family_id", familyId)
                .gte("date", format(startOfMonth(month), "yyyy-MM-dd"))
                .lte("date", format(endOfMonth(month), "yyyy-MM-dd"))
                .order("date", { ascending: false }),
            supabase.from("family_members").select("*").eq("family_id", familyId),
            supabase.from("accounts").select("*").eq("family_id", familyId),
            supabase.from("categories").select("*").eq("family_id", familyId),
        ]);
        setItems((fx.data as FixedItem[]) ?? []);
        setTransactions((tx.data as Transaction[]) ?? []);
        setMembers((mem.data as FamilyMember[]) ?? []);
        setAccounts((acc.data as Account[]) ?? []);
        setCategories((cat.data as Category[]) ?? []);
        setIsLoading(false);
    }, [familyId, month]);

    useEffect(() => {
        fetchData();
        const onChange = () => fetchData();
        window.addEventListener("transactions-changed", onChange);
        return () => window.removeEventListener("transactions-changed", onChange);
    }, [fetchData]);

    const sortedItems = useMemo(
        () => [...items].sort((a, b) => recurringDay(a) - recurringDay(b) || a.description.localeCompare(b.description)),
        [items]
    );
    const fixedExpenses = useMemo(
        () => items.filter(i => !isQuotaLike(i, categories)).reduce((a, i) => a + monthlyAmount(i), 0),
        [items, categories]
    );
    const fixedQuotas = useMemo(
        () => items.filter(i => isQuotaLike(i, categories)).reduce((a, i) => a + monthlyAmount(i), 0),
        [items, categories]
    );

    const familyTx = useMemo(
        () => transactions.filter(t => monthKey(t.date) === monthKey(month) && isFamilyScope(t, members)),
        [transactions, members, month]
    );

    const dayInfo = useMemo(() => {
        const info: Record<string, DayInfo> = {};
        const get = (k: string) => (info[k] ??= { expense: 0, income: 0, recurring: 0 });
        for (const t of familyTx) {
            const k = t.date.slice(0, 10);
            if (t.type === "expense") get(k).expense += Number(t.amount);
            else get(k).income += Number(t.amount);
        }
        for (const i of items) {
            const due = dueDateIn(i, month);
            if (due) get(due).recurring += Number(i.amount);
        }
        return info;
    }, [familyTx, items, month]);

    const dayTx = useMemo(() => (selectedDay ? familyTx.filter(t => t.date.slice(0, 10) === selectedDay) : []), [familyTx, selectedDay]);
    const dayRecurring = useMemo(() => (selectedDay ? items.filter(i => dueDateIn(i, month) === selectedDay) : []), [items, month, selectedDay]);

    const accountOf = (id: string) => accounts.find(a => a.id === id);

    return (
        <div className="space-y-4 md:space-y-6 animate-up">
            <PageHeader
                title="Ricorrenti"
                subtitle="Spese fisse e scadenze"
                action={
                    <button onClick={() => setIsModalOpen(true)} className="btn-primary px-4">
                        <Plus size={18} /> <span className="hidden sm:inline">Nuova ricorrente</span><span className="sm:hidden">Nuova</span>
                    </button>
                }
            />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
                {/* Ricorrenti */}
                <section className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                        <div className="soft-card">
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Spese fisse / mese</p>
                            <p className="text-xl font-extrabold text-slate-900 tabular-nums mt-1">{isLoading ? "…" : formatEUR(fixedExpenses)}</p>
                        </div>
                        <div className="soft-card">
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Quote ed entrate fisse</p>
                            <p className="text-xl font-extrabold text-emerald-600 tabular-nums mt-1">{isLoading ? "…" : formatEUR(fixedQuotas)}</p>
                        </div>
                    </div>

                    <div className="card px-4 py-2">
                        <h2 className="section-title pt-2 pb-1">Ricorrenti attive</h2>
                        {isLoading ? (
                            <div className="space-y-2 py-2">
                                <Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" />
                            </div>
                        ) : sortedItems.length === 0 ? (
                            <EmptyState icon={Repeat} title="Nessuna ricorrente"
                                text="Aggiungi affitto, bollette, quote mensili o abbonamenti per non dimenticarli."
                                action={<button onClick={() => setIsModalOpen(true)} className="btn-primary"><Plus size={18} /> Nuova ricorrente</button>} />
                        ) : (
                            <ul className="divide-y divide-slate-100">
                                {sortedItems.map(i => {
                                    const acc = accountOf(i.account_id);
                                    return (
                                        <li key={i.id}>
                                            <button onClick={() => setEditing(i)} className="w-full flex items-center gap-3 py-3 min-h-11 text-left rounded-xl active:bg-slate-50">
                                                <div className="w-11 h-11 shrink-0 rounded-2xl bg-amber-50 text-amber-700 flex flex-col items-center justify-center leading-none">
                                                    <span className="text-xs font-bold">{i.frequency === "yearly" ? "anno" : "giorno"}</span>
                                                    <span className="text-base font-extrabold">{recurringDay(i)}</span>
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-bold text-slate-900 truncate">{i.description}</p>
                                                    <p className="text-[13px] text-slate-500 truncate">
                                                        {accountLabel(acc)} · per {i.beneficiary_id ? memberName(members, i.beneficiary_id) : "la famiglia"}
                                                        {i.frequency === "yearly" && i.next_generation_date ? ` · ${format(parseLocalDate(i.next_generation_date), "dd/MM")}` : ""}
                                                    </p>
                                                </div>
                                                <span className={`font-extrabold tabular-nums shrink-0 ${i.type === "income" ? "text-emerald-600" : "text-slate-900"}`}>
                                                    {formatEUR(Number(i.amount))}
                                                </span>
                                                <ChevronRight size={18} className="text-slate-300 shrink-0" />
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </section>

                {/* Calendario */}
                <section className="soft-card space-y-3">
                    <h2 className="section-title flex items-center gap-2"><CalendarDays size={16} /> Calendario</h2>
                    <MonthSwitcher value={month} onChange={setMonth} />
                    {isLoading ? <Skeleton className="h-72" /> : <MonthCalendar month={month} info={dayInfo} onSelect={setSelectedDay} />}
                </section>
            </div>

            <Sheet open={!!selectedDay} onClose={() => setSelectedDay(null)}
                title={selectedDay ? formatDayLong(selectedDay) : ""}
                subtitle={dayTx.length ? `${dayTx.length} moviment${dayTx.length === 1 ? "o" : "i"} di famiglia` : undefined}>
                {dayRecurring.length > 0 && (
                    <div className="mb-3 rounded-2xl bg-amber-50 p-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-amber-700 mb-1">Ricorrenti previste</p>
                        {dayRecurring.map(i => (
                            <div key={i.id} className="flex justify-between gap-3 text-sm font-semibold text-amber-900 py-0.5">
                                <span className="truncate">{i.description}</span>
                                <span className="tabular-nums shrink-0">{formatEUR(Number(i.amount))}</span>
                            </div>
                        ))}
                    </div>
                )}
                {dayTx.length ? (
                    <div className="divide-y divide-slate-100">
                        {dayTx.map(t => <MovementCard key={t.id} t={t} members={members} showDate={false} />)}
                    </div>
                ) : (
                    <EmptyState icon={CalendarDays} title="Nessun movimento" text="Nessuna spesa o entrata di famiglia in questo giorno." />
                )}
            </Sheet>

            {editing && (
                <RecurringEditSheet key={editing.id} item={editing} onClose={() => setEditing(null)}
                    onSaved={() => { setEditing(null); fetchData(); }} />
            )}

            {isModalOpen && (
                <AddTransactionModal
                    initialIsRecurring
                    onClose={() => setIsModalOpen(false)}
                    onSuccess={() => { setIsModalOpen(false); fetchData(); }}
                />
            )}
        </div>
    );
}
