import type { FamilyKind } from "@/lib/familyScope";

export type TypeFilter = "all" | "expense" | "income";

/** Stringa vuota = nessun filtro. beneficiary "family" = beneficiario NULL. */
export interface TxFilters {
    type: TypeFilter;
    payer: string;
    beneficiary: string;
    category: string;
    account: string;
    /** pagatore O beneficiario (da URL ?member=) */
    member: string;
    kind: FamilyKind | "";
    showPersonal: boolean;
}

export const EMPTY_FILTERS: TxFilters = {
    type: "all",
    payer: "",
    beneficiary: "",
    category: "",
    account: "",
    member: "",
    kind: "",
    showPersonal: false,
};

export const KINDS: FamilyKind[] = ["family", "kids", "cross", "shared", "income", "transfer", "personal"];

export const countAdvancedFilters = (f: TxFilters) =>
    [f.payer, f.beneficiary, f.category, f.account, f.member, f.kind].filter(Boolean).length + (f.showPersonal ? 1 : 0);
