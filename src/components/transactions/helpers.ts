import type { Account, Category, FamilyMember } from "@/lib/types";
import { isJointAccount, isMealVoucherAccount, parentsOf } from "@/lib/familyScope";

/** "1.234,50" / "12,5" / "12.50" -> numero (NaN se non valido). */
export function parseAmount(raw: string): number {
    let s = (raw || "").replace(/[€\s]/g, "");
    if (!s) return NaN;
    if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(",", ".");
    if (!/^\d*\.?\d*$/.test(s)) return NaN;
    return Number(s);
}

/** Tiene solo cifre e un separatore decimale (virgola o punto), max 2 decimali. */
export function sanitizeAmountInput(raw: string): string {
    const s = raw.replace(/[^\d.,]/g, "");
    const m = s.match(/^(\d*)([.,]?)(\d{0,2})/);
    return m ? `${m[1]}${m[2]}${m[3]}` : "";
}

/** 12.5 -> "12,5" per l'input. */
export const amountToInput = (n: number | null | undefined) => (n ? String(n).replace(".", ",") : "");

export const isGiroCategory = (c: Pick<Category, "name"> | null | undefined) =>
    !!c?.name?.toLowerCase().includes("giroconto");

/**
 * Chi paga, dato il conto: conto personale -> titolare; buoni pasto -> l'adulto nel nome;
 * conto comune -> profilo attivo (se adulto), altrimenti il primo adulto.
 */
export function derivePayer(acc: Pick<Account, "name" | "owner_id"> | undefined, members: FamilyMember[], activeId?: string | null): string {
    const parents = parentsOf(members);
    if (acc?.owner_id) return acc.owner_id;
    if (acc && isMealVoucherAccount(acc)) {
        const byName = parents.find(p => acc.name.toLowerCase().includes(p.name.toLowerCase()));
        if (byName) return byName.id;
    }
    if (activeId && parents.some(p => p.id === activeId)) return activeId;
    return parents[0]?.id ?? activeId ?? "";
}

/** Ordine conti: comune, personali, buoni pasto, altri. */
export function sortAccounts<T extends Pick<Account, "name" | "owner_id">>(accounts: T[]): T[] {
    const rank = (a: T) => (isJointAccount(a) ? 0 : a.owner_id ? 1 : isMealVoucherAccount(a) ? 2 : 3);
    return [...accounts].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export const initialOf = (s: string | null | undefined) => (s?.trim()?.[0] ?? "?").toUpperCase();

/** CSV con separatore ";" (Excel italiano) e BOM UTF-8. */
export function downloadCSV(filename: string, rows: (string | number)[][]) {
    const esc = (v: string | number) => {
        const s = String(v ?? "");
        return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = "﻿" + rows.map(r => r.map(esc).join(";")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
