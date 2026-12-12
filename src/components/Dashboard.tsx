"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format, subMonths } from "date-fns";
import { AlertCircle, Plus, ReceiptText } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { formatMonthLabel, monthKey } from "@/lib/format";
import { accountLabel, isJointAccount } from "@/lib/familyScope";
import {
    buildContribution,
    buildSettlement,
    computeContributionStatus,
    computeRebalance,
    endOfMonthISO,
    sortedParents,
} from "@/lib/rebalance";
import type { Account } from "@/lib/types";
import { useToast } from "./ui/Toast";
import { MonthSwitcher } from "./ui/MonthSwitcher";
import { EmptyState, Skeleton } from "./ui/EmptyState";
import { useDashboardData } from "./dashboard/useDashboardData";
import { computeHomeStats } from "./dashboard/stats";
import { generateRecurringForCurrentMonth } from "./dashboard/recurring";
import { SettlementCard, type SettlementPreview } from "./dashboard/SettlementCard";
import { QuotaCard, type QuotaRow } from "./dashboard/QuotaCard";
import { KpiGrid } from "./dashboard/KpiGrid";
import { CategoryBreakdown } from "./dashboard/CategoryBreakdown";
import { BeneficiaryBreakdown } from "./dashboard/BeneficiaryBreakdown";
import { RecentTransactions } from "./dashboard/RecentTransactions";
import { JointStatementCard } from "./dashboard/JointStatementCard";

const openAddTransaction = () => window.dispatchEvent(new CustomEvent("open-add-transaction"));
const notifyChanged = () => window.dispatchEvent(new CustomEvent("transactions-changed"));

/** Nome leggibile di un conto, col nome reale tra parentesi se diverso (es. "Conto comune (Fideuram)"). */
const describeAccount = (a: Account | undefined) => {
    if (!a) return "—";
    const label = accountLabel(a);
    return isJointAccount(a) && a.name && a.name.toLowerCase() !== label.toLowerCase() ? `${label} (${a.name})` : label;
};

export default function Dashboard() {
    const { member } = useAuth();
    const toast = useToast();
    const familyId = member?.family_id;
    const [selectedMonth, setSelectedMonth] = useState<Date>(() => new Date());
    const { data, loading, error, reload } = useDashboardData(familyId, selectedMonth);
    const { members, categories, accounts, transactions, mealVoucherBalance, lastJointExpenseDate } = data;

    const month = format(selectedMonth, "yyyy-MM");
    const prevMonth = format(subMonths(selectedMonth, 1), "yyyy-MM");
    const monthLabel = formatMonthLabel(selectedMonth);
    const recordDate = endOfMonthISO(selectedMonth);

    // Promemoria estratto: mese passato senza nessuna spesa dal conto comune
    const isPastMonth = month < format(new Date(), "yyyy-MM");
    const remindStatement = isPastMonth && !transactions.some(
        t => t.type === "expense" && monthKey(t.date) === month && isJointAccount(t.accounts),
    );

    // --- Ricorrenze (fixed_items): una sola volta per famiglia/mese, anche in StrictMode ---
    const recurringStarted = useRef<string | null>(null);
    useEffect(() => {
        if (!familyId || recurringStarted.current === familyId) return;
        recurringStarted.current = familyId;
        generateRecurringForCurrentMonth(familyId).then(n => {
            if (n > 0) {
                toast(n === 1 ? "Aggiunto 1 movimento ricorrente" : `Aggiunti ${n} movimenti ricorrenti`, "info");
                notifyChanged();
            }
        });
    }, [familyId, toast]);

    // --- Calcoli ---
    const stats = useMemo(
        () => computeHomeStats(transactions, members, categories, month, prevMonth),
        [transactions, members, categories, month, prevMonth],
    );
    const rebalance = useMemo(() => computeRebalance(transactions, members, month), [transactions, members, month]);
    const quotaStatus = useMemo(() => computeContributionStatus(transactions, members, month), [transactions, members, month]);
    const parents = useMemo(() => sortedParents(members).slice(0, 2), [members]);
    const sharedAccount = accounts.find(a => a.owner_id === null && isJointAccount(a)) ?? accounts.find(a => a.owner_id === null);

    const settlementPlan = useMemo(() => {
        if (!rebalance || !familyId) return null;
        return buildSettlement({ rebalance, accounts, categories, familyId, monthDate: selectedMonth });
    }, [rebalance, accounts, categories, familyId, selectedMonth]);

    const settlementPreview: SettlementPreview | { error: string } | null = useMemo(() => {
        if (!settlementPlan) return null;
        if ("error" in settlementPlan) return settlementPlan;
        const { row } = settlementPlan;
        return {
            amount: settlementPlan.amount,
            realDebt: settlementPlan.realDebt,
            date: row.date,
            description: row.description,
            accountName: describeAccount(accounts.find(a => a.id === row.account_id)),
            categoryName: categories.find(c => c.id === row.category_id)?.name ?? "—",
        };
    }, [settlementPlan, accounts, categories]);

    const quotaRows: QuotaRow[] = parents.map(p => ({
        member: p,
        paid: !!quotaStatus[p.id],
        fromAccount: accounts.find(a => a.owner_id === p.id) ? describeAccount(accounts.find(a => a.owner_id === p.id)) : null,
    }));

    // --- Azioni (scrivono movimenti reali: sempre dietro ConfirmSheet) ---
    const busyRef = useRef(false); // BUG-13: blocco sincrono anti doppio tap
    const [busy, setBusy] = useState(false);

    const runExclusive = useCallback(async (fn: () => Promise<boolean>) => {
        if (busyRef.current) return false;
        busyRef.current = true;
        setBusy(true);
        try {
            return await fn();
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }, []);

    const handleSettlement = () =>
        runExclusive(async () => {
            if (!settlementPlan || "error" in settlementPlan) {
                toast(settlementPlan && "error" in settlementPlan ? settlementPlan.error : "Niente da pareggiare.", "error");
                return false;
            }
            const { error: err } = await supabase.from("transactions").insert(settlementPlan.row);
            if (err) {
                console.error("Errore pareggio:", err);
                toast(`Pareggio non registrato: ${err.message}`, "error");
                return false;
            }
            toast(`Pareggio registrato: ${settlementPlan.debtor.name} → ${settlementPlan.creditor.name}`, "success");
            notifyChanged();
            return true;
        });

    const handleRecordContribution = (memberId: string) =>
        runExclusive(async () => {
            const m = members.find(x => x.id === memberId);
            if (!m) return false;
            if (quotaStatus[memberId]) {
                toast(`La quota di ${m.name} risulta già versata.`, "info");
                return true;
            }
            const plan = buildContribution({ member: m, accounts, categories, monthDate: selectedMonth });
            if ("error" in plan) {
                toast(plan.error, "error");
                return false;
            }
            const { error: err } = await supabase.from("transactions").insert(plan.rows);
            if (err) {
                console.error("Errore registrazione quota:", err);
                toast(`Quota non registrata: ${err.message}`, "error");
                return false;
            }
            toast(`Quota di ${m.name} registrata`, "success");
            notifyChanged();
            return true;
        });

    const isEmpty = !loading && !error && stats.scopeCount === 0;

    return (
        <div className="space-y-4 md:space-y-6 animate-up">
            {/* Header */}
            <header className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-500">Cashflow di Famiglia</p>
                        <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight truncate">
                            Ciao {member?.name ?? ""}
                        </h1>
                    </div>
                    <button
                        type="button"
                        onClick={openAddTransaction}
                        aria-label="Aggiungi movimento"
                        className="tap-target w-12 h-12 rounded-2xl bg-indigo-600 text-white shadow-sm active:scale-95"
                    >
                        <Plus size={24} />
                    </button>
                </div>
                <MonthSwitcher value={selectedMonth} onChange={setSelectedMonth} className="md:max-w-sm" />
            </header>

            {error && (
                <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
                    <AlertCircle size={20} className="shrink-0" />
                    <span className="flex-1">{error}</span>
                    <button type="button" onClick={() => reload()} className="min-h-11 px-3 rounded-xl font-bold active:bg-rose-100">
                        Riprova
                    </button>
                </div>
            )}

            {loading ? (
                <DashboardSkeleton />
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 items-start">
                    <div className="space-y-4 md:space-y-6 min-w-0">
                        {!isEmpty && (
                            <SettlementCard
                                rebalance={rebalance}
                                monthLabel={monthLabel}
                                preview={settlementPreview}
                                busy={busy}
                                onConfirm={handleSettlement}
                            />
                        )}
                        <QuotaCard
                            rows={quotaRows}
                            monthLabel={monthLabel}
                            date={recordDate}
                            toAccount={describeAccount(sharedAccount)}
                            busy={busy}
                            onRecord={handleRecordContribution}
                        />
                        <JointStatementCard lastDate={lastJointExpenseDate} remind={remindStatement} monthLabel={monthLabel} />
                        {!isEmpty && (
                            <KpiGrid
                                familySpend={stats.familySpend}
                                familySpendTrend={stats.familySpendTrend}
                                jointIncome={stats.jointIncome}
                                jointIncomeTrend={stats.jointIncomeTrend}
                                jointNet={stats.jointNet}
                                mealVoucherBalance={mealVoucherBalance}
                            />
                        )}
                    </div>
                    <div className="space-y-4 md:space-y-6 min-w-0">
                        {isEmpty ? (
                            <div className="soft-card">
                                <EmptyState
                                    icon={ReceiptText}
                                    title={`Nessun movimento a ${monthLabel.toLowerCase()}`}
                                    text="Aggiungi la prima spesa di famiglia del mese: comparirà qui con il pareggio aggiornato."
                                    action={
                                        <button type="button" onClick={openAddTransaction} className="btn-primary">
                                            <Plus size={20} /> Aggiungi movimento
                                        </button>
                                    }
                                />
                            </div>
                        ) : (
                            <>
                                <CategoryBreakdown slices={stats.categorySlices} donut={stats.donut} total={stats.familySpend} month={month} />
                                <BeneficiaryBreakdown rows={stats.beneficiaries} />
                                <RecentTransactions items={stats.recent} members={members} month={month} />
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function DashboardSkeleton() {
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6" aria-busy="true" aria-label="Caricamento">
            <div className="space-y-4 md:space-y-6">
                <Skeleton className="h-52" />
                <Skeleton className="h-40" />
                <div className="grid grid-cols-2 gap-3">
                    <Skeleton className="h-28" />
                    <Skeleton className="h-28" />
                    <Skeleton className="h-28" />
                    <Skeleton className="h-28" />
                </div>
            </div>
            <div className="space-y-4 md:space-y-6">
                <Skeleton className="h-80" />
                <Skeleton className="h-64" />
            </div>
        </div>
    );
}
