import type { Category, FamilyMember, Transaction } from "@/lib/types";
import { monthKey } from "@/lib/format";
import { isFamilyScope, isJointAccount } from "@/lib/familyScope";
import { selectCrossLoans, selectGroupExpenses, sortedParents } from "@/lib/rebalance";

const sum = (txs: Transaction[]) => txs.reduce((acc, t) => acc + Number(t.amount), 0);
const isSettlementRow = (t: Transaction) => (t.description ?? "").toLowerCase().startsWith("pareggio spese");

/** Variazione % rispetto al mese prima; null se il mese prima era a zero. */
export const trendPct = (curr: number, prev: number) => (prev === 0 ? null : ((curr - prev) / prev) * 100);

export interface CategorySlice {
    id: string | null;
    name: string;
    value: number;
    pct: number;
    color: string;
}

export interface BeneficiaryRow {
    key: string;
    label: string;
    sublabel?: string;
    memberId: string | null;
    value: number;
}

export const PALETTE = ["#6366f1", "#10b981", "#f59e0b", "#f43f5e", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16"];
const OTHER_COLOR = "#94a3b8";
const MAX_SLICES = 6;

export function computeHomeStats(
    transactions: Transaction[],
    members: FamilyMember[],
    categories: Category[],
    month: string,
    prevMonth: string,
) {
    const cur = transactions.filter(t => monthKey(t.date) === month);
    const prev = transactions.filter(t => monthKey(t.date) === prevMonth);

    // "Spese famiglia": spese di gruppo (famiglia, figli/animali, tutto ciò che esce da
    // conto comune / buoni pasto) da QUALSIASI conto. Esclusi giroconti, pareggi e
    // prestiti tra adulti (BUG-1).
    const groupCur = selectGroupExpenses(cur, members);
    const groupPrev = selectGroupExpenses(prev, members);
    const familySpend = sum(groupCur);
    const familySpendPrev = sum(groupPrev);

    // Conto comune (cointestato, owner_id NULL, buoni pasto esclusi)
    const jointIn = (txs: Transaction[]) => sum(txs.filter(t => t.type === "income" && isJointAccount(t.accounts)));
    const jointOut = (txs: Transaction[]) => sum(txs.filter(t => t.type === "expense" && isJointAccount(t.accounts)));
    const jointIncome = jointIn(cur);
    const jointIncomePrev = jointIn(prev);
    const jointNet = jointIncome - jointOut(cur);
    const jointNetPrev = jointIncomePrev - jointOut(prev);

    // Categorie (stesso insieme di "Spese famiglia": le barre sommano al KPI)
    const byCat = new Map<string, { id: string | null; name: string; value: number }>();
    for (const t of groupCur) {
        const id = t.categories?.id ?? t.category_id ?? null;
        const name = t.categories?.name ?? categories.find(c => c.id === id)?.name ?? "Senza categoria";
        const key = id ?? "__none__";
        const e = byCat.get(key) ?? { id, name, value: 0 };
        e.value += Number(t.amount);
        byCat.set(key, e);
    }
    const sorted = [...byCat.values()].sort((a, b) => b.value - a.value);
    const categorySlices: CategorySlice[] = sorted.map((c, i) => ({
        ...c,
        pct: familySpend > 0 ? (c.value / familySpend) * 100 : 0,
        color: i < MAX_SLICES ? PALETTE[i % PALETTE.length] : OTHER_COLOR,
    }));
    // Per il donut: prime N + "Altre"
    const donut = categorySlices.slice(0, MAX_SLICES).map(c => ({ name: c.name, value: c.value, color: c.color }));
    const rest = categorySlices.slice(MAX_SLICES).reduce((a, c) => a + c.value, 0);
    if (rest > 0) donut.push({ name: "Altre", value: rest, color: OTHER_COLOR });

    // Per chi spendiamo
    const byId = new Map(members.map(m => [m.id, m]));
    const rows: BeneficiaryRow[] = [];
    const famiglia = sum(groupCur.filter(t => !t.beneficiary_id));
    if (famiglia > 0) rows.push({ key: "family", label: "Famiglia", sublabel: "Spese per tutti", memberId: null, value: famiglia });
    for (const m of members.filter(x => x.role === "child" || x.role === "pet")) {
        const v = sum(groupCur.filter(t => t.beneficiary_id === m.id));
        if (v > 0) rows.push({ key: m.id, label: m.name, sublabel: m.role === "pet" ? "Animale" : "Figli", memberId: m.id, value: v });
    }
    const parents = sortedParents(members);
    const cross = selectCrossLoans(cur, members).filter(t => !isSettlementRow(t));
    for (const payer of parents) {
        for (const ben of parents) {
            if (payer.id === ben.id) continue;
            const v = sum(cross.filter(t => t.payer_id === payer.id && t.beneficiary_id === ben.id));
            if (v > 0) rows.push({ key: `${payer.id}>${ben.id}`, label: `${payer.name} → ${ben.name}`, sublabel: "Pagato per l'altro", memberId: ben.id, value: v });
        }
    }
    for (const p of parents) {
        const v = sum(groupCur.filter(t => t.beneficiary_id === p.id));
        if (v > 0) rows.push({ key: `shared>${p.id}`, label: `Conto comune → ${p.name}`, sublabel: "Dal conto comune o buoni pasto", memberId: p.id, value: v });
    }
    // Beneficiari non riconosciuti (membro cancellato ecc.)
    const known = new Set(rows.map(r => r.memberId).filter(Boolean));
    const orphan = sum(groupCur.filter(t => t.beneficiary_id && !byId.has(t.beneficiary_id) && !known.has(t.beneficiary_id)));
    if (orphan > 0) rows.push({ key: "orphan", label: "Altri", memberId: null, value: orphan });
    rows.sort((a, b) => b.value - a.value);

    // Ultimi movimenti in scope famiglia
    const scope = cur.filter(t => isFamilyScope(t, members));
    const recent = [...scope]
        .sort((a, b) => (a.date === b.date ? (b.created_at ?? "").localeCompare(a.created_at ?? "") : b.date.localeCompare(a.date)))
        .slice(0, 8);

    return {
        familySpend,
        familySpendTrend: trendPct(familySpend, familySpendPrev),
        jointIncome,
        jointIncomeTrend: trendPct(jointIncome, jointIncomePrev),
        jointNet,
        jointNetPrev,
        categorySlices,
        donut,
        beneficiaries: rows,
        recent,
        scopeCount: scope.length,
    };
}

export type HomeStats = ReturnType<typeof computeHomeStats>;
