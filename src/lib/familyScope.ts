/**
 * REGOLE "FAMIGLIA"
 * L'app ora traccia SOLO le spese familiari: ciò che si spende per la famiglia
 * (comune, figli, animali), ciò che un adulto spende per l'altro, e i movimenti
 * del conto cointestato / buoni pasto. Le spese personali (Fabio per sé, Giulia
 * per sé) e le entrate su conti personali (es. stipendio) NON fanno parte dello
 * scope familiare: restano nel DB ma sono nascoste di default.
 *
 * Usare SEMPRE questi helper invece di ripetere i filtri nelle pagine.
 */
import type { Account, FamilyMember, Transaction } from "./types";

type AccLike = Pick<Account, "name" | "owner_id"> | null | undefined;
type MemberLike = Pick<FamilyMember, "id" | "role">;

export const isMealVoucherAccount = (a: AccLike) => !!a?.name?.toLowerCase().includes("buoni pasto");
/** Conto cointestato: owner_id NULL e non buoni pasto. */
export const isJointAccount = (a: AccLike) => !!a && a.owner_id === null && !isMealVoucherAccount(a);
/** Conto "di famiglia" (cointestato o buoni pasto): le spese da qui non pesano sul patrimonio personale. */
export const isSharedAccount = (a: AccLike) => isJointAccount(a) || isMealVoucherAccount(a);

export const isTransfer = (t: Pick<Transaction, "categories">) =>
    !!t.categories?.name?.toLowerCase().includes("giroconto");
export const isSettlement = (t: Pick<Transaction, "description">) =>
    !!t.description?.toLowerCase().startsWith("pareggio spese");

export type FamilyKind =
    | "family"        // spesa per tutta la famiglia
    | "kids"          // spesa per figli / animali
    | "cross"         // un adulto paga per l'altro (o pareggio)
    | "shared"        // spesa da conto cointestato/buoni pasto per un adulto
    | "income"        // entrata su conto cointestato / buoni pasto
    | "transfer"      // giroconto (quota verso il cointestato)
    | "personal";     // fuori scope: spesa personale o entrata su conto personale

export function classify(t: Transaction, members: MemberLike[]): FamilyKind {
    const role = (id: string | null | undefined) => members.find(m => m.id === id)?.role;
    const shared = isSharedAccount(t.accounts);

    if (t.type === "income") {
        if (shared) return isTransfer(t) ? "transfer" : "income";
        return "personal";
    }
    if (isTransfer(t)) return "transfer";
    if (isSettlement(t)) return "cross";
    if (!t.beneficiary_id) return "family";
    const r = role(t.beneficiary_id);
    if (r === "child" || r === "pet") return "kids";
    if (t.beneficiary_id !== t.payer_id) return "cross";
    return shared ? "shared" : "personal";
}

/** True se il movimento fa parte della contabilità familiare (da mostrare di default). */
export const isFamilyScope = (t: Transaction, members: MemberLike[]) => {
    const k = classify(t, members);
    // La quota esce dal conto personale (expense giroconto): mostriamo solo il lato "entrata" sul cointestato.
    if (k === "transfer") return t.type === "income";
    return k !== "personal";
};

export const KIND_LABEL: Record<FamilyKind, string> = {
    family: "Famiglia",
    kids: "Figli",
    cross: "Per l'altro",
    shared: "Conto comune",
    income: "Entrata comune",
    transfer: "Quota",
    personal: "Personale",
};

export const parentsOf = <T extends MemberLike & { id: string }>(members: T[]) =>
    members.filter(m => m.role === "parent").sort((a, b) => String(a.id).localeCompare(String(b.id)));

/** Nome leggibile del conto (es. "C/C Fabio" -> "Conto Fabio"). */
export function accountLabel(a: AccLike): string {
    if (!a?.name) return "—";
    if (isMealVoucherAccount(a)) return "Buoni pasto";
    if (isJointAccount(a)) return "Conto comune";
    return a.name.replace(/^C\/C\s*/i, "Conto ");
}
