"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { endOfMonth, format, startOfMonth, subMonths } from "date-fns";
import { supabase } from "@/lib/supabase";
import type { Account, Category, FamilyMember, Transaction } from "@/lib/types";

const TX_SELECT =
    "*, categories(name, id, type), payer:family_members!payer_id(name, id, role), beneficiary:family_members!beneficiary_id(name, id, role), accounts(id, name, owner_id)";

export interface DashboardData {
    members: FamilyMember[];
    categories: Category[];
    accounts: Account[];
    /** Movimenti del mese selezionato + mese precedente (per i trend). */
    transactions: Transaction[];
    /** Saldo cumulativo dei conti buoni pasto (entrate − uscite, tutti i mesi). */
    mealVoucherBalance: number;
    /** Data dell'ultima spesa registrata sul conto comune (qualsiasi mese), null se nessuna. */
    lastJointExpenseDate: string | null;
}

const EMPTY: DashboardData = { members: [], categories: [], accounts: [], transactions: [], mealVoucherBalance: 0, lastJointExpenseDate: null };

/**
 * Carica in parallelo tutto ciò che serve alla Home per il mese `month`.
 * Ricarica su cambio mese e sull'evento globale `transactions-changed`.
 */
export function useDashboardData(familyId: string | undefined, month: Date) {
    const [data, setData] = useState<DashboardData>(EMPTY);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const reqId = useRef(0);
    const monthStr = format(month, "yyyy-MM");

    const load = useCallback(async () => {
        if (!familyId) return;
        const id = ++reqId.current;
        const [y, m] = monthStr.split("-").map(Number);
        const monthDate = new Date(y, m - 1, 1);
        const from = format(startOfMonth(subMonths(monthDate, 1)), "yyyy-MM-dd");
        const to = format(endOfMonth(monthDate), "yyyy-MM-dd");

        const [mRes, cRes, aRes, tRes, bpRes, ljRes] = await Promise.all([
            supabase.from("family_members").select("*").eq("family_id", familyId),
            supabase.from("categories").select("*").eq("family_id", familyId).order("name"),
            supabase.from("accounts").select("*").eq("family_id", familyId),
            supabase
                .from("transactions")
                .select(TX_SELECT)
                .eq("family_id", familyId)
                .gte("date", from)
                .lte("date", to)
                .order("date", { ascending: false })
                .order("created_at", { ascending: false }),
            // Buoni pasto: saldo cumulativo, solo i movimenti di quei conti.
            supabase
                .from("transactions")
                .select("amount, type, accounts!inner(name)")
                .eq("family_id", familyId)
                .ilike("accounts.name", "%buoni pasto%"),
            // Ultima spesa sul conto comune (cointestato, buoni pasto esclusi): promemoria import estratto.
            supabase
                .from("transactions")
                .select("date, accounts!inner(owner_id, name)")
                .eq("family_id", familyId)
                .eq("type", "expense")
                .is("accounts.owner_id", null)
                .not("accounts.name", "ilike", "%buoni pasto%")
                .order("date", { ascending: false })
                .limit(1),
        ]);
        if (id !== reqId.current) return; // risposta superata da una richiesta più recente

        const firstErr = mRes.error || cRes.error || aRes.error || tRes.error || bpRes.error;
        if (firstErr) {
            console.error("Errore caricamento Home:", firstErr);
            setError("Impossibile caricare i dati. Controlla la connessione e riprova.");
        } else {
            setError(null);
        }

        const bp = (bpRes.data ?? []) as { amount: number; type: string }[];
        const mealVoucherBalance = bp.reduce(
            (acc, t) => acc + (t.type === "income" ? Number(t.amount) : t.type === "expense" ? -Number(t.amount) : 0),
            0,
        );

        setData({
            members: (mRes.data ?? []) as FamilyMember[],
            categories: (cRes.data ?? []) as Category[],
            accounts: (aRes.data ?? []) as Account[],
            transactions: (tRes.data ?? []) as unknown as Transaction[],
            mealVoucherBalance,
            // Errore non bloccante: la card mostra solo "nessun movimento"
            lastJointExpenseDate: ((ljRes.data ?? []) as { date: string }[])[0]?.date ?? null,
        });
        setLoadedKey(monthStr);
    }, [familyId, monthStr]);

    useEffect(() => {
        // setState avviene solo dopo l'await della fetch, non in modo sincrono nell'effetto.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        load();
    }, [load]);

    useEffect(() => {
        const onChange = () => { load(); };
        window.addEventListener("transactions-changed", onChange);
        return () => window.removeEventListener("transactions-changed", onChange);
    }, [load]);

    return {
        data,
        /** true finché i dati del mese selezionato non sono arrivati */
        loading: loadedKey !== monthStr,
        error,
        reload: load,
    };
}
