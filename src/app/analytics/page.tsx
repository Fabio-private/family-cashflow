"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import dynamic from "next/dynamic";
import { format, startOfMonth, endOfMonth, subMonths, getDaysInMonth, isSameMonth, isAfter } from "date-fns";
import { it } from "date-fns/locale";
import { BarChart3 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import type { FamilyMember, Transaction } from "@/lib/types";
import { classify, isFamilyScope, isSettlement, isSharedAccount, accountLabel } from "@/lib/familyScope";
import { formatEUR, formatEURCompact, monthKey } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { MonthSwitcher } from "@/components/ui/MonthSwitcher";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";
import { BarList, type BarItem } from "@/components/analytics/BarList";
import { TREND_COLORS, type TrendPoint } from "@/components/analytics/TrendChart";

const TrendChart = dynamic(() => import("@/components/analytics/TrendChart"), {
    ssr: false,
    loading: () => <Skeleton className="h-[220px]" />,
});

const sum = (txs: Transaction[]) => txs.reduce((a, t) => a + Number(t.amount), 0);

/** Raggruppa per chiave mantenendo etichetta, ordinato per importo decrescente. */
function groupBy(txs: Transaction[], keyOf: (t: Transaction) => { key: string; label: string }): BarItem[] {
    const map = new Map<string, BarItem>();
    for (const t of txs) {
        const { key, label } = keyOf(t);
        const cur = map.get(key) ?? { key, label, value: 0 };
        cur.value += Number(t.amount);
        map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.value - a.value);
}

export default function AnalyticsPage() {
    const { member } = useAuth();
    const [month, setMonth] = useState<Date>(new Date());
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [members, setMembers] = useState<FamilyMember[]>([]);
    // Chiave dell'ultimo caricamento completato: lo skeleton appare solo cambiando mese
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const familyId = member?.family_id;

    const fetchData = useCallback(() => {
        if (!familyId) return;
        // 6 mesi: servono per l'andamento e per la media dei 3 mesi precedenti
        const start = format(startOfMonth(subMonths(month, 5)), "yyyy-MM-dd");
        const end = format(endOfMonth(month), "yyyy-MM-dd");

        return Promise.all([
            supabase
                .from("transactions")
                .select("*, categories(name), accounts(name, owner_id)")
                .eq("family_id", familyId)
                .gte("date", start)
                .lte("date", end)
                .order("date", { ascending: false }),
            supabase.from("family_members").select("*").eq("family_id", familyId),
        ]).then(([txRes, memRes]) => {
            setError(txRes.error || memRes.error ? "Impossibile caricare i dati. Riprova." : null);
            setTransactions((txRes.data as Transaction[]) ?? []);
            setMembers((memRes.data as FamilyMember[]) ?? []);
            setLoadedKey(`${familyId}|${monthKey(month)}`);
        });
    }, [month, familyId]);

    const isLoading = loadedKey !== `${familyId}|${monthKey(month)}`;

    useEffect(() => {
        fetchData();
        const onChange = () => fetchData();
        window.addEventListener("transactions-changed", onChange);
        return () => window.removeEventListener("transactions-changed", onChange);
    }, [fetchData]);

    // Solo scope famiglia; i pareggi sono rimborsi tra adulti e non vanno contati come spesa
    const scoped = useMemo(() => transactions.filter(t => isFamilyScope(t, members)), [transactions, members]);
    const allSpending = useMemo(() => scoped.filter(t => t.type === "expense" && !isSettlement(t)), [scoped]);
    // "Spese famiglia" = stessa definizione della Home: le spese di un adulto per l'altro
    // non sono spese di famiglia (compaiono solo in "Per chi si è speso").
    const spending = useMemo(() => allSpending.filter(t => classify(t, members) !== "cross"), [allSpending, members]);
    const incomes = useMemo(() => scoped.filter(t => t.type === "income"), [scoped]);

    const mk = monthKey(month);
    const monthSpending = useMemo(() => spending.filter(t => monthKey(t.date) === mk), [spending, mk]);
    const monthAllSpending = useMemo(() => allSpending.filter(t => monthKey(t.date) === mk), [allSpending, mk]);
    const monthIncome = useMemo(() => sum(incomes.filter(t => monthKey(t.date) === mk)), [incomes, mk]);
    const monthTotal = sum(monthSpending);

    const trend: TrendPoint[] = useMemo(() => Array.from({ length: 6 }, (_, i) => {
        const d = subMonths(month, 5 - i);
        const k = monthKey(d);
        const label = format(d, "MMM", { locale: it });
        return {
            label: label.charAt(0).toUpperCase() + label.slice(1),
            expense: Math.round(sum(spending.filter(t => monthKey(t.date) === k))),
            income: Math.round(sum(incomes.filter(t => monthKey(t.date) === k))),
        };
    }), [spending, incomes, month]);

    const categories: BarItem[] = useMemo(() => {
        const prevKeys = [1, 2, 3].map(n => monthKey(subMonths(month, n)));
        const prev = spending.filter(t => prevKeys.includes(monthKey(t.date)));
        const catKey = (t: Transaction) => ({ key: t.categories?.name ?? "Altro", label: t.categories?.name ?? "Altro" });
        const cur = groupBy(monthSpending, catKey);
        const prevAvg = new Map(groupBy(prev, catKey).map(i => [i.key, i.value / 3]));
        return cur.map(i => ({ ...i, compare: prevAvg.get(i.key) ?? 0 }));
    }, [spending, monthSpending, month]);

    const byBeneficiary: BarItem[] = useMemo(() => groupBy(monthAllSpending, t => {
        if (!t.beneficiary_id) return { key: "family", label: "Famiglia" };
        const m = members.find(x => x.id === t.beneficiary_id);
        if (!m) return { key: "other", label: "Altro" };
        if (m.role === "parent") return { key: m.id, label: `Per ${m.name}` };
        return { key: m.id, label: m.name };
    }), [monthAllSpending, members]);

    const byPayer: BarItem[] = useMemo(() => groupBy(monthAllSpending, t => {
        if (isSharedAccount(t.accounts)) {
            const l = accountLabel(t.accounts);
            return { key: `acc-${l}`, label: l };
        }
        const m = members.find(x => x.id === t.payer_id);
        return { key: t.payer_id ?? "?", label: m ? `${m.name} (conto suo)` : "Altro" };
    }), [monthAllSpending, members]);

    const pace = useMemo(() => {
        const now = new Date();
        const days = getDaysInMonth(month);
        if (isAfter(startOfMonth(month), now)) return null;
        const current = isSameMonth(month, now);
        const elapsed = current ? now.getDate() : days;
        const avg = monthTotal / Math.max(1, elapsed);
        return { avg, projection: current ? avg * days : monthTotal, current, remaining: days - elapsed };
    }, [month, monthTotal]);

    const isEmpty = !isLoading && monthSpending.length === 0 && monthIncome === 0;

    return (
        <div className="space-y-4 md:space-y-6 animate-up">
            <PageHeader title="Analisi" subtitle="Solo spese di famiglia, figli e conto comune" />
            <MonthSwitcher value={month} onChange={setMonth} />

            {error && <p className="soft-card text-sm font-semibold text-rose-600">{error}</p>}

            {isLoading ? (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Skeleton className="h-28" />
                    <Skeleton className="h-28" />
                    <Skeleton className="h-72" />
                    <Skeleton className="h-72" />
                </div>
            ) : (
                <>
                    {/* KPI */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <Kpi label="Spese famiglia" value={formatEURCompact(monthTotal)} />
                        <Kpi label="Entrate comuni" value={formatEURCompact(monthIncome)} tone="text-emerald-600" />
                        <Kpi label="Media al giorno" value={pace ? formatEUR(pace.avg) : "—"} />
                        <Kpi
                            label={pace?.current ? "Proiezione fine mese" : "Totale mese"}
                            value={pace ? formatEURCompact(pace.projection) : "—"}
                            hint={pace?.current ? `mancano ${pace.remaining} giorni` : undefined}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
                        <section className="soft-card lg:col-span-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <h2 className="section-title">Ultimi 6 mesi</h2>
                                <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-sm" style={{ background: TREND_COLORS.expense }} /> Spese famiglia
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-sm" style={{ background: TREND_COLORS.income }} /> Entrate comuni
                                    </span>
                                </div>
                            </div>
                            <TrendChart data={trend} />
                            <p className="text-xs text-slate-500 mt-2">
                                Entrate comuni = quote versate e altre entrate sul conto cointestato e sui buoni pasto.
                            </p>
                        </section>

                        {isEmpty ? (
                            <div className="soft-card lg:col-span-2">
                                <EmptyState icon={BarChart3} title="Nessun movimento di famiglia"
                                    text="In questo mese non ci sono spese o entrate familiari registrate." />
                            </div>
                        ) : (
                            <>
                                <section className="soft-card">
                                    <h2 className="section-title">Categorie del mese</h2>
                                    <p className="text-xs text-slate-500 mt-0.5 mb-4">
                                        La tacca scura è la media dei 3 mesi precedenti; in rosso le voci in aumento.
                                    </p>
                                    {categories.length ? <BarList items={categories} compareLabel="media 3 mesi" />
                                        : <p className="text-sm text-slate-500">Nessuna spesa nel mese.</p>}
                                </section>

                                <div className="space-y-4">
                                    <section className="soft-card">
                                        <h2 className="section-title mb-4">Per chi si è speso</h2>
                                        <BarList items={byBeneficiary} color="bg-amber-500" />
                                    </section>
                                    <section className="soft-card">
                                        <h2 className="section-title mb-4">Chi ha pagato</h2>
                                        <BarList items={byPayer} color="bg-sky-500" />
                                        {monthTotal > 0 && (
                                            <p className="text-xs text-slate-500 mt-3">
                                                {byPayer.map(p => `${p.label} ${Math.round((p.value / monthTotal) * 100)}%`).join(" · ")}
                                            </p>
                                        )}
                                    </section>
                                </div>
                            </>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

function Kpi({ label, value, hint, tone = "text-slate-900" }: { label: string; value: string; hint?: string; tone?: string }) {
    return (
        <div className="soft-card">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
            <p className={`text-xl md:text-2xl font-extrabold tabular-nums mt-1 ${tone}`}>{value}</p>
            {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
        </div>
    );
}
