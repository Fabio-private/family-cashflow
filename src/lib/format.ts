import { format } from "date-fns";
import { it } from "date-fns/locale";

const eur = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const eurCompact = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** 1234.5 -> "1.234,50 €" */
export const formatEUR = (n: number | string | null | undefined) => eur.format(Number(n) || 0);
/** 1234.5 -> "1.235 €" (senza decimali, per KPI e grafici) */
export const formatEURCompact = (n: number | string | null | undefined) => eurCompact.format(Number(n) || 0);
/** Importo con segno: +12,00 € / -12,00 € */
export const formatSigned = (n: number, type: "income" | "expense") =>
    `${type === "income" ? "+" : "−"}${formatEUR(Math.abs(n))}`;

/**
 * Parsa una data "yyyy-MM-dd" come data LOCALE (new Date("2026-01-31") è UTC
 * e in alcuni fusi cade nel giorno/mese precedente).
 */
export function parseLocalDate(s: string): Date {
    if (!s) return new Date(NaN);
    const [y, m, d] = s.slice(0, 10).split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
}

/** "yyyy-MM" di una data stringa o Date, senza sorprese di fuso. */
export const monthKey = (d: string | Date) =>
    typeof d === "string" ? d.slice(0, 7) : format(d, "yyyy-MM");

/** Oggi in formato yyyy-MM-dd (locale, non UTC). */
export const todayISO = () => format(new Date(), "yyyy-MM-dd");

export const formatDayShort = (s: string) => format(parseLocalDate(s), "d MMM", { locale: it });
export const formatDayLong = (s: string) => format(parseLocalDate(s), "EEEE d MMMM", { locale: it });
export const formatMonthLabel = (d: Date) => {
    const s = format(d, "MMMM yyyy", { locale: it });
    return s.charAt(0).toUpperCase() + s.slice(1);
};
