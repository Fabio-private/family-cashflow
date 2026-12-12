"use client";

import { useCallback, useEffect, useState } from "react";
import { Wrench } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Category, FamilyMember } from "@/lib/types";
import { createCategorizer, VIRTUAL_CATEGORIES } from "@/lib/statement/categorize";
import { formatEUR } from "@/lib/format";
import { useToast } from "@/components/ui/Toast";
import { ConfirmSheet } from "@/components/ui/Sheet";

interface Props {
    familyId: string;
    jointAccountId: string;
    categories: Category[];
    members: FamilyMember[];
    onFixed: () => void;
}

interface Fix { id: string; description: string; amount: number; newCategoryId: string; newCategoryName: string }

/** Un import = un insert in blocco: le righe hanno lo stesso created_at. */
const MIN_BATCH = 5;

/**
 * Correzione una tantum: con la prima versione dell'import, se la famiglia non aveva
 * una categoria "Altro", gli esercenti non riconosciuti finivano nella prima categoria
 * in ordine alfabetico ("Abbigliamento"). Qui si ricategorizzano SOLO le righe nate da
 * un import (stesso created_at in blocco) che oggi l'algoritmo non metterebbe lì.
 */
export function MiscategorizedFix({ familyId, jointAccountId, categories, members, onFixed }: Props) {
    const toast = useToast();
    const [fixes, setFixes] = useState<Fix[]>([]);
    const [wrongName, setWrongName] = useState("");
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);

    const scan = useCallback(async () => {
        // La prima categoria spesa in ordine alfabetico (escluso Giroconto) era il ripiego sbagliato
        const firstExpense = [...categories]
            .filter(c => c.type === "expense" && !c.name.toLowerCase().includes("giroconto"))
            .sort((a, b) => a.name.localeCompare(b.name))[0];
        if (!firstExpense || firstExpense.name.trim().toLowerCase() === "altro") { setFixes([]); return; }

        const { data, error } = await supabase
            .from("transactions")
            .select("id, description, amount, type, created_at, category_id")
            .eq("family_id", familyId)
            .eq("account_id", jointAccountId)
            .eq("type", "expense")
            .limit(5000);
        if (error || !data) return;

        const batchSize = new Map<string, number>();
        for (const t of data) batchSize.set(t.created_at, (batchSize.get(t.created_at) ?? 0) + 1);

        const categorize = createCategorizer({
            categories,
            members,
            history: [], // niente storico: è proprio lo storico ad essere inquinato
        });
        const out: Fix[] = [];
        for (const t of data) {
            if (t.category_id !== firstExpense.id) continue;
            if ((batchSize.get(t.created_at) ?? 0) < MIN_BATCH) continue; // inserito a mano: non si tocca
            const s = categorize({ amount: -Math.abs(Number(t.amount)), merchant: t.description ?? "", rawText: t.description ?? "", bankCategory: "" });
            if (!s.categoryId || s.categoryId === firstExpense.id) continue;
            out.push({ id: t.id, description: t.description ?? "", amount: Number(t.amount), newCategoryId: s.categoryId, newCategoryName: s.categoryName });
        }
        setWrongName(firstExpense.name);
        setFixes(out);
    }, [familyId, jointAccountId, categories, members]);

    useEffect(() => { scan(); }, [scan]);

    const apply = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const realId = new Map<string, string>();
            for (const [virtualId, v] of Object.entries(VIRTUAL_CATEGORIES)) {
                if (!fixes.some(f => f.newCategoryId === virtualId)) continue;
                const existing = categories.find(c => c.type === v.type && c.name.trim().toLowerCase() === v.name.toLowerCase());
                if (existing) { realId.set(virtualId, existing.id); continue; }
                const { data, error } = await supabase.from("categories")
                    .insert({ name: v.name, type: v.type, family_id: familyId }).select("*").single();
                if (error || !data) throw new Error(`Categoria ${v.name} non creata`);
                realId.set(virtualId, (data as Category).id);
            }
            const byCat = new Map<string, string[]>();
            for (const f of fixes) {
                const cat = realId.get(f.newCategoryId) ?? f.newCategoryId;
                byCat.set(cat, [...(byCat.get(cat) ?? []), f.id]);
            }
            for (const [cat, ids] of byCat) {
                const { error } = await supabase.from("transactions").update({ category_id: cat }).in("id", ids);
                if (error) throw error;
            }
            toast(`${fixes.length} movimenti corretti`, "success");
            window.dispatchEvent(new CustomEvent("transactions-changed"));
            setConfirm(false);
            setFixes([]);
            onFixed();
        } catch (e) {
            toast(e instanceof Error ? e.message : "Correzione non riuscita", "error");
        } finally {
            setBusy(false);
        }
    };

    if (!fixes.length) return null;
    const total = fixes.reduce((s, f) => s + f.amount, 0);
    const summary = [...fixes.reduce((m, f) => m.set(f.newCategoryName, (m.get(f.newCategoryName) ?? 0) + f.amount), new Map<string, number>())]
        .sort((a, b) => b[1] - a[1]);

    return (
        <div className="soft-card border-amber-200 bg-amber-50/60">
            <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><Wrench size={20} /></div>
                <div className="min-w-0">
                    <p className="font-bold text-slate-900">Correggi {fixes.length} movimenti in «{wrongName}»</p>
                    <p className="text-sm text-slate-600 mt-0.5">
                        Un import precedente ha messo per errore in {wrongName} gli esercenti non riconosciuti ({formatEUR(total)}). Verranno spostati così:
                    </p>
                    <ul className="mt-2 text-sm text-slate-700 space-y-0.5">
                        {summary.map(([name, v]) => <li key={name}>• {name}: <b>{formatEUR(v)}</b></li>)}
                    </ul>
                </div>
            </div>
            <button onClick={() => setConfirm(true)} className="btn-primary w-full mt-4">Correggi ora</button>
            <ConfirmSheet
                open={confirm}
                title={`Correggere ${fixes.length} movimenti?`}
                message={`Cambia solo la categoria dei movimenti importati finiti per errore in ${wrongName}. I movimenti inseriti a mano non vengono toccati.`}
                confirmLabel="Correggi"
                loading={busy}
                onConfirm={apply}
                onCancel={() => setConfirm(false)}
            />
        </div>
    );
}
