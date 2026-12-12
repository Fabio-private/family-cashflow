/**
 * LOGICA DI PAREGGIO (rebalancing) TRA I DUE ADULTI — modulo puro e testabile.
 *
 * Estratto 1:1 da Dashboard.tsx (rebalanceData / contributionStatus /
 * handleSettlement / handleRecordContribution), formule validate: NON cambiarle
 * senza rileggere AUDIT.md (BUG-1, BUG-2/3/4, BUG-5, BUG-7, BUG-8, BUG-9,
 * BUG-10, BUG-11, BUG-12, BUG-13).
 *
 * Unica differenza: il confronto del mese avviene sulla stringa "yyyy-MM"
 * (monthKey) invece di format(new Date(t.date)), che con date "yyyy-MM-dd"
 * interpretate in UTC poteva slittare di mese (BUG-5).
 *
 * ASSUNZIONE "2 ADULTI" (BUG-6): supportati esattamente 2 parents, ordinati per id
 * (il primo occupa lo slot "a", il secondo lo slot "b"). Con 3+ parents gli
 * adulti oltre i primi 2 sono ignorati.
 */
import { endOfMonth, format } from "date-fns";
import { it } from "date-fns/locale";
import type { Account, Category, FamilyMember, Transaction } from "./types";
import { isJointContribution } from "./incomeClassification";
import { monthKey } from "./format";

type Member = Pick<FamilyMember, "id" | "name" | "role"> & Partial<FamilyMember>;

const lower = (s: string | null | undefined) => (s ?? "").toLowerCase();
const isGiroconto = (t: Transaction) => lower(t.categories?.name).includes("giroconto");
const isSettlementRow = (t: Transaction) => lower(t.description).startsWith("pareggio spese");
// BUG-9: cointestato = SOLO owner_id === null
const isJoint = (t: Transaction) => !!t.accounts && t.accounts.owner_id === null;
const isMealVoucher = (t: Transaction) => lower(t.accounts?.name).includes("buoni pasto");
const sum = (txs: Transaction[]) => txs.reduce((acc, t) => acc + Number(t.amount), 0);

/** Parents ordinati per id (BUG-10: identificati per ruolo, non per nome). */
export function sortedParents<T extends Member>(members: T[]): T[] {
    return members
        .filter(m => m.role === "parent")
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

const childOrPetIds = (members: Member[]) =>
    members.filter(m => m.role === "child" || m.role === "pet").map(m => m.id);

/**
 * Spese di gruppo: gravano sul budget famiglia. Escludono prestiti adulto↔adulto
 * e pareggi (BUG-1). Include tutto ciò che esce da cointestato/buoni pasto.
 */
export function selectGroupExpenses(transactions: Transaction[], members: Member[]): Transaction[] {
    const kids = childOrPetIds(members);
    return transactions.filter(t => {
        if (t.type !== "expense") return false;
        if (isGiroconto(t)) return false;
        if (isSettlementRow(t)) return false;
        if (isJoint(t) || isMealVoucher(t)) return true;
        if (t.beneficiary_id === null) return true;
        if (kids.includes(t.beneficiary_id)) return true;
        return false;
    });
}

/**
 * Prestiti incrociati tra adulti da conto personale (es. Fabio paga per Giulia)
 * + righe di pareggio: entrano nel rebalancing ma NON nelle spese di gruppo.
 */
export function selectCrossLoans(transactions: Transaction[], members: Member[]): Transaction[] {
    const adultIds = members.filter(m => m.role === "parent").map(m => m.id);
    return transactions.filter(t => {
        if (t.type !== "expense") return false;
        if (isGiroconto(t)) return false;
        if (!t.beneficiary_id || t.payer_id === t.beneficiary_id) return false;
        if (!adultIds.includes(t.payer_id) || !adultIds.includes(t.beneficiary_id)) return false;
        if (isJoint(t) || isMealVoucher(t)) return false;
        return true;
    });
}

/** Entrate su conti cointestati o buoni pasto. */
export function selectJointIncome(transactions: Transaction[]): Transaction[] {
    return transactions.filter(t => t.type === "income" && (isJoint(t) || isMealVoucher(t)));
}

export interface ParentShare<T extends Member = Member> {
    member: T;
    /** Quote/versamenti al conto cointestato (isJointContribution) */
    contributions: number;
    /** Spese famiglia/figli pagate da conto personale */
    paidCommon: number;
    /** Spese per l'altro adulto da conto personale (pareggi esclusi) */
    paidForOther: number;
    /** Pareggi già registrati in questo mese (pagati da questo adulto) */
    settlementsPaid: number;
    /** contributions + paidCommon + paidForOther + settlementsPaid (= formula originale) */
    total: number;
}

export interface RebalanceResult<T extends Member = Member> {
    /** Primo parent per id (slot storico "fabio") */
    a: ParentShare<T>;
    /** Secondo parent per id (slot storico "giulia") */
    b: ParentShare<T>;
    /** (totalA − totalB) / 2. >0 ⇒ b deve ad a; <0 ⇒ a deve a b. */
    netBalance: number;
    totalActivity: number;
}

/** Sotto questa soglia (mezzo centesimo) i due adulti sono considerati in pari. */
export const SETTLED_EPSILON = 0.005;
export const isSettled = (r: RebalanceResult | null) => !r || Math.abs(r.netBalance) < SETTLED_EPSILON;

/**
 * Calcolo del pareggio per il mese `month` ("yyyy-MM").
 * `transactions` deve contenere almeno tutti i movimenti di quel mese.
 */
export function computeRebalance<T extends Member>(
    transactions: Transaction[],
    members: T[],
    month: string,
): RebalanceResult<T> | null {
    const parents = sortedParents(members);
    if (parents.length > 2) {
        console.warn(`[rebalance] ${parents.length} parents trovati, supportati solo 2: gli altri sono ignorati.`);
    }
    if (parents.length < 2) return null;
    const [pa, pb] = parents;

    const groupExpenses = selectGroupExpenses(transactions, members);
    const crossLoans = selectCrossLoans(transactions, members);
    const jointIncome = selectJointIncome(transactions);
    if (groupExpenses.length === 0 && crossLoans.length === 0 && jointIncome.length === 0) return null;

    const inMonth = (t: Transaction) => monthKey(t.date) === month;

    // 1. Spese rilevanti: gruppo + cross-loans, esclusi conti joint/buoni pasto (BUG-11):
    // le spese da lì non gravano sul patrimonio personale del payer.
    const currentMonthExpenses = [...groupExpenses, ...crossLoans].filter(
        t => inMonth(t) && !(isJoint(t) || isMealVoucher(t)),
    );

    // 2. Contributi verso il cointestato (income esterno escluso via helper, BUG-2/3/4).
    const currentMonthContributions = jointIncome.filter(t => inMonth(t) && isJointContribution(t));

    const kids = childOrPetIds(members);
    const common = currentMonthExpenses.filter(t => !t.beneficiary_id || kids.includes(t.beneficiary_id));

    const share = (me: T, other: T): ParentShare<T> => {
        const paidCommon = sum(common.filter(t => t.payer_id === me.id));
        const forOther = currentMonthExpenses.filter(t => t.payer_id === me.id && t.beneficiary_id === other.id);
        const settlementsPaid = sum(forOther.filter(isSettlementRow));
        const paidForOther = sum(forOther.filter(t => !isSettlementRow(t)));
        const contributions = sum(currentMonthContributions.filter(t => t.payer_id === me.id));
        return {
            member: me,
            contributions,
            paidCommon,
            paidForOther,
            settlementsPaid,
            total: contributions + paidCommon + paidForOther + settlementsPaid,
        };
    };

    const a = share(pa, pb);
    const b = share(pb, pa);
    return {
        a,
        b,
        netBalance: (a.total - b.total) / 2,
        totalActivity: a.total + b.total,
    };
}

/** Chi deve a chi, quanto (debito "reale" = |netBalance|). null se in pari. */
export function debtOf<T extends Member>(r: RebalanceResult<T> | null) {
    if (!r || isSettled(r)) return null;
    const debtor = r.netBalance > 0 ? r.b.member : r.a.member;
    const creditor = r.netBalance > 0 ? r.a.member : r.b.member;
    return { debtor, creditor, amount: Math.abs(r.netBalance) };
}

/** Quota mensile versata (≥600€, solo contributi veri al cointestato) per ciascun parent. */
export const QUOTA_AMOUNT = 600;

export function computeContributionStatus(
    transactions: Transaction[],
    members: Member[],
    month: string,
): Record<string, boolean> {
    const parents = sortedParents(members).slice(0, 2);
    const monthTxs = transactions.filter(t => monthKey(t.date) === month);
    const status: Record<string, boolean> = {};
    for (const p of parents) {
        status[p.id] = monthTxs.some(
            t => isJointContribution(t) && t.payer_id === p.id && Number(t.amount) >= QUOTA_AMOUNT,
        );
    }
    return status;
}

/** Data di registrazione di pareggi e quote: ultimo giorno del mese visualizzato (BUG-8). */
export const endOfMonthISO = (monthDate: Date) => format(endOfMonth(monthDate), "yyyy-MM-dd");

export type NewTransaction = Omit<Transaction, "id" | "created_at" | "categories" | "payer" | "beneficiary" | "accounts">;

/**
 * Riga di pareggio. La riga entra in `paidForOther` del debitore che la formula divide
 * per 2 (BUG-7): per azzerare un netBalance N serve un movimento di 2N.
 */
export function buildSettlement<T extends Member>(args: {
    rebalance: RebalanceResult<T>;
    accounts: Pick<Account, "id" | "owner_id">[];
    categories: Pick<Category, "id" | "name">[];
    familyId: string;
    monthDate: Date;
}): { row: NewTransaction; debtor: T; creditor: T; amount: number; realDebt: number } | { error: string } {
    const debt = debtOf(args.rebalance);
    if (!debt) return { error: "Siete già in pari." };
    const { debtor, creditor } = debt;
    const amount = Math.round(debt.amount * 2 * 100) / 100;
    const settlementCat =
        args.categories.find(c => c.name.trim().toLowerCase() === "altro") || args.categories[0];
    const debtorAccount = args.accounts.find(a => a.owner_id === debtor.id);
    if (!debtorAccount) return { error: `Conto personale di ${debtor.name} non trovato.` };
    if (!settlementCat) return { error: "Nessuna categoria disponibile per il pareggio." };

    const monthLabel = format(args.monthDate, "MMMM yyyy", { locale: it });
    return {
        debtor,
        creditor,
        amount,
        realDebt: debt.amount,
        row: {
            payer_id: debtor.id,
            beneficiary_id: creditor.id,
            amount,
            description: `Pareggio Spese - ${monthLabel}`,
            type: "expense",
            category_id: settlementCat.id,
            account_id: debtorAccount.id,
            family_id: args.familyId,
            date: endOfMonthISO(args.monthDate),
        },
    };
}

/** Coppia di righe per la quota mensile: uscita dal conto personale + entrata sul cointestato. */
export function buildContribution(args: {
    member: Pick<FamilyMember, "id" | "family_id">;
    accounts: Pick<Account, "id" | "owner_id">[];
    categories: Pick<Category, "id" | "name" | "type">[];
    monthDate: Date;
}): { rows: NewTransaction[]; sharedAccountId: string; personalAccountId: string } | { error: string } {
    const { member } = args;
    const sharedAccount = args.accounts.find(a => a.owner_id === null);
    const personalAccount = args.accounts.find(a => a.owner_id === member.id);
    // BUG-12: lookup giroconto case-insensitive
    const catExpense = args.categories.find(c => lower(c.name).includes("giroconto") && c.type === "expense");
    const catIncome = args.categories.find(c => lower(c.name).includes("giroconto") && c.type === "income");

    if (!sharedAccount || !personalAccount || !catExpense || !catIncome) {
        return {
            error: "Configurazione incompleta: servono il conto comune, il conto personale e le categorie Giroconto.",
        };
    }
    const date = endOfMonthISO(args.monthDate);
    const description = "Quota Mensile Fideuram (Automatico)";
    return {
        sharedAccountId: sharedAccount.id,
        personalAccountId: personalAccount.id,
        rows: [
            {
                amount: QUOTA_AMOUNT,
                description,
                type: "expense",
                category_id: catExpense.id,
                payer_id: member.id,
                beneficiary_id: null,
                account_id: personalAccount.id,
                family_id: member.family_id,
                date,
            },
            {
                amount: QUOTA_AMOUNT,
                description,
                type: "income",
                category_id: catIncome.id,
                payer_id: member.id,
                beneficiary_id: null,
                account_id: sharedAccount.id,
                family_id: member.family_id,
                date,
            },
        ],
    };
}
