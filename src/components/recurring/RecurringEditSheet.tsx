"use client";

import { useState } from "react";
import { format, getDaysInMonth } from "date-fns";
import { supabase } from "@/lib/supabase";
import type { FixedItem } from "@/lib/types";
import { parseLocalDate } from "@/lib/format";
import { Sheet, ConfirmSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

/** Giorno del mese in cui la ricorrente viene generata (da next_generation_date, fallback created_at). */
export function recurringDay(item: Pick<FixedItem, "next_generation_date" | "created_at">): number {
    const src = item.next_generation_date || item.created_at;
    const d = src ? parseLocalDate(src) : new Date(NaN);
    return isNaN(d.getTime()) ? 1 : d.getDate();
}

/** Sposta next_generation_date al giorno scelto, nello stesso mese (giorno limitato alla fine mese). */
function withDay(item: FixedItem, day: number): string {
    const base = item.next_generation_date ? parseLocalDate(item.next_generation_date) : new Date();
    const safeBase = isNaN(base.getTime()) ? new Date() : base;
    const d = Math.min(Math.max(1, day), getDaysInMonth(safeBase));
    return format(new Date(safeBase.getFullYear(), safeBase.getMonth(), d), "yyyy-MM-dd");
}

export function RecurringEditSheet({ item, onClose, onSaved }: {
    item: FixedItem;
    onClose: () => void;
    onSaved: () => void;
}) {
    const toast = useToast();
    // Stato inizializzato dalle props: il genitore monta il componente con key={item.id}
    const [amount, setAmount] = useState(() => String(item.amount));
    const [description, setDescription] = useState(() => item.description ?? "");
    const [day, setDay] = useState(() => String(recurringDay(item)));
    const [saving, setSaving] = useState(false);
    const [confirmOff, setConfirmOff] = useState(false);

    const save = async () => {
        const value = parseFloat(amount.replace(",", "."));
        const d = parseInt(day, 10);
        if (!value || value <= 0) return toast("Inserisci un importo valido", "error");
        if (!d || d < 1 || d > 31) return toast("Il giorno deve essere tra 1 e 31", "error");
        if (!description.trim()) return toast("Inserisci una descrizione", "error");
        setSaving(true);
        const { error } = await supabase
            .from("fixed_items")
            .update({ amount: value, description: description.trim(), next_generation_date: withDay(item, d) })
            .eq("id", item.id)
            .eq("family_id", item.family_id);
        setSaving(false);
        if (error) return toast("Errore nel salvataggio: " + error.message, "error");
        toast("Ricorrente aggiornata");
        onSaved();
    };

    const deactivate = async () => {
        setSaving(true);
        const { error } = await supabase
            .from("fixed_items")
            .update({ active: false })
            .eq("id", item.id)
            .eq("family_id", item.family_id);
        setSaving(false);
        setConfirmOff(false);
        if (error) return toast("Errore: " + error.message, "error");
        toast("Ricorrente disattivata");
        onSaved();
    };

    return (
        <>
            <Sheet open={!confirmOff} onClose={onClose} title="Modifica ricorrente" subtitle={item.description}
                footer={
                    <div className="flex gap-3">
                        <button onClick={() => setConfirmOff(true)} className="btn-secondary flex-1 text-rose-600">Disattiva</button>
                        <button onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? "Salvo…" : "Salva"}</button>
                    </div>
                }>
                <div className="space-y-4">
                    <div>
                        <label className="field-label" htmlFor="rec-desc">Descrizione</label>
                        <input id="rec-desc" className="field" value={description} onChange={e => setDescription(e.target.value)} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="field-label" htmlFor="rec-amount">Importo (€)</label>
                            <input id="rec-amount" className="field" inputMode="decimal" value={amount}
                                onChange={e => setAmount(e.target.value)} />
                        </div>
                        <div>
                            <label className="field-label" htmlFor="rec-day">Giorno del mese</label>
                            <input id="rec-day" className="field" inputMode="numeric" type="number" min={1} max={31}
                                value={day} onChange={e => setDay(e.target.value)} />
                        </div>
                    </div>
                    <p className="text-xs text-slate-500">
                        Le modifiche valgono per i prossimi movimenti generati; quelli già registrati non cambiano.
                    </p>
                </div>
            </Sheet>
            <ConfirmSheet
                open={confirmOff}
                title="Disattivare la ricorrente?"
                message={<>«{item.description}» non verrà più generata automaticamente. I movimenti già registrati restano.</>}
                confirmLabel="Disattiva"
                danger
                loading={saving}
                onConfirm={deactivate}
                onCancel={() => setConfirmOff(false)}
            />
        </>
    );
}
