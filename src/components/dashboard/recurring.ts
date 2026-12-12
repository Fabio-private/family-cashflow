import { format } from "date-fns";
import { supabase } from "@/lib/supabase";
import { monthKey, parseLocalDate } from "@/lib/format";
import type { FixedItem } from "@/lib/types";
import type { NewTransaction } from "@/lib/rebalance";

/**
 * Generazione dei movimenti ricorrenti (fixed_items) per il mese CORRENTE.
 *
 * Anti-duplicati:
 *  - guard in-memory per (famiglia, mese): in StrictMode / navigazioni ripetute
 *    la generazione parte una sola volta per sessione e le chiamate concorrenti
 *    condividono la stessa promise;
 *  - prima di inserire rilegge dal DB i movimenti del mese corrente e salta le voci
 *    già presenti (stessa descrizione, tipo e pagante: l'importo NON è confrontato,
 *    così una riga ritoccata a mano non viene rigenerata);
 *  - le date sono confrontate come stringhe "yyyy-MM" (niente new Date su "yyyy-MM-dd").
 */
const runs = new Map<string, Promise<number>>();

export function generateRecurringForCurrentMonth(familyId: string): Promise<number> {
    const now = new Date();
    const key = `${familyId}:${format(now, "yyyy-MM")}`;
    let p = runs.get(key);
    if (!p) {
        p = run(familyId, now).catch(err => {
            console.error("Errore generazione ricorrenti:", err);
            runs.delete(key); // permette un nuovo tentativo più avanti
            return 0;
        });
        runs.set(key, p);
    }
    return p;
}

async function run(familyId: string, now: Date): Promise<number> {
    const currentMonth = format(now, "yyyy-MM");
    const monthStart = `${currentMonth}-01`;
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const monthEnd = format(lastDay, "yyyy-MM-dd");

    const [{ data: items, error: itemsErr }, { data: existing, error: txErr }] = await Promise.all([
        supabase.from("fixed_items").select("*").eq("active", true).eq("family_id", familyId),
        supabase
            .from("transactions")
            .select("description, type, payer_id, date")
            .eq("family_id", familyId)
            .gte("date", monthStart)
            .lte("date", monthEnd),
    ]);
    if (itemsErr) throw itemsErr;
    if (txErr) throw txErr;
    if (!items || items.length === 0) return 0;

    const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
    const seen = new Set(
        (existing ?? [])
            .filter(t => monthKey(String(t.date)) === currentMonth)
            .map(t => `${norm(t.description)}|${t.type}|${t.payer_id}`),
    );

    const rows: NewTransaction[] = [];
    for (const item of items as FixedItem[]) {
        const anchorStr = (item.next_generation_date || item.created_at || "").slice(0, 10);
        if (!anchorStr) continue;
        const anchor = parseLocalDate(anchorStr);
        if (Number.isNaN(anchor.getTime())) continue;

        // Non generare prima del mese di partenza.
        if (monthKey(anchorStr) > currentMonth) continue;
        // Annuali: solo nel mese dell'ancora.
        if (item.frequency === "yearly" && anchor.getMonth() !== now.getMonth()) continue;

        const k = `${norm(item.description)}|${item.type}|${item.payer_id}`;
        if (seen.has(k)) continue;
        seen.add(k);

        const day = Math.min(anchor.getDate(), lastDay.getDate());
        rows.push({
            amount: item.amount,
            description: item.description,
            type: item.type,
            category_id: item.category_id as string,
            payer_id: item.payer_id,
            beneficiary_id: item.beneficiary_id,
            account_id: item.account_id,
            family_id: familyId,
            date: format(new Date(now.getFullYear(), now.getMonth(), day), "yyyy-MM-dd"),
        });
    }

    if (rows.length === 0) return 0;
    const { error } = await supabase.from("transactions").insert(rows);
    if (error) throw error;
    return rows.length;
}
