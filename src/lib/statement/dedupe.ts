/**
 * DEDUPLICA estratto conto vs movimenti già presenti sul conto comune — modulo puro.
 *
 * Una riga dell'estratto è "duplicate" se in app esiste un movimento sul conto comune con:
 *   - stesso tipo e stesso importo al centesimo, data entro ±3 giorni (preferita la più vicina);
 *   - oppure, per le entrate giroconto (quote), un'entrata giroconto dello stesso importo e
 *     dello stesso payer nello stesso mese (la quota registrata dalla Home ha data fine mese).
 * Ogni movimento app può abbinarsi a una sola riga.
 */
import { parseLocalDate } from "../format";

export type DedupeStatus = "new" | "duplicate";

export interface DedupeRow {
    id: string;
    date: string;
    /** Valore assoluto */
    amount: number;
    type: "expense" | "income";
    /** true per le entrate quota/giroconto */
    isTransferIn?: boolean;
    /** Payer previsto (per le quote), se noto */
    payerId?: string | null;
}

export interface ExistingTx {
    id: string;
    date: string;
    amount: number;
    type: "expense" | "income";
    payer_id: string | null;
    description?: string | null;
    /** Nome categoria (per riconoscere i giroconti) */
    categoryName?: string | null;
}

export interface DedupeResult {
    status: DedupeStatus;
    /** id del movimento app abbinato */
    matchId?: string;
}

export const DATE_TOLERANCE_DAYS = 3;

const cents = (n: number) => Math.round(Math.abs(Number(n)) * 100);
const dayDiff = (a: string, b: string) =>
    Math.round(Math.abs(parseLocalDate(a).getTime() - parseLocalDate(b).getTime()) / 86_400_000);
const isGiro = (t: ExistingTx) =>
    /giroconto/i.test(t.categoryName ?? "") || /^(quota|giroconto)/i.test((t.description ?? "").trim());

export function dedupeRows(rows: DedupeRow[], existing: ExistingTx[], tolerance = DATE_TOLERANCE_DAYS): Map<string, DedupeResult> {
    const out = new Map<string, DedupeResult>();
    const used = new Set<string>();
    rows.forEach(r => out.set(r.id, { status: "new" }));

    // Passate a distanza crescente: prima le coppie con la stessa data, poi ±1, ±2, ±3.
    // Così una riga con un gemello esatto non "ruba" il movimento di un'altra riga.
    for (let d = 0; d <= tolerance; d++) {
        for (const r of rows) {
            if (out.get(r.id)?.status === "duplicate") continue;
            const hit = existing.find(
                t => !used.has(t.id) && t.type === r.type && cents(t.amount) === cents(r.amount) && dayDiff(t.date, r.date) === d,
            );
            if (hit) {
                used.add(hit.id);
                out.set(r.id, { status: "duplicate", matchId: hit.id });
            }
        }
    }

    // Quote: stesso mese, stesso importo, stesso payer (se noto), categoria giroconto
    for (const r of rows) {
        if (!r.isTransferIn || r.type !== "income" || out.get(r.id)?.status === "duplicate") continue;
        const hit = existing.find(
            t =>
                !used.has(t.id) &&
                t.type === "income" &&
                isGiro(t) &&
                cents(t.amount) === cents(r.amount) &&
                t.date.slice(0, 7) === r.date.slice(0, 7) &&
                (!r.payerId || t.payer_id === r.payerId),
        );
        if (hit) {
            used.add(hit.id);
            out.set(r.id, { status: "duplicate", matchId: hit.id });
        }
    }
    return out;
}
