"use client";

import Link from "next/link";
import { BellRing, FileUp, Landmark } from "lucide-react";
import { formatDayLong } from "@/lib/format";

interface Props {
    /** Ultima spesa registrata sul conto comune (qualsiasi mese) */
    lastDate: string | null;
    /** Mese visualizzato chiuso e senza spese dal conto comune: promemoria */
    remind: boolean;
    monthLabel: string;
}

/** Card compatta "Conto comune": ultimo movimento importato e accesso rapido all'import dell'estratto. */
export function JointStatementCard({ lastDate, remind, monthLabel }: Props) {
    return (
        <section aria-labelledby="joint-title"
            className={`soft-card flex items-center gap-3 ${remind ? "border-amber-300 bg-amber-50/70" : ""}`}>
            <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${remind ? "bg-amber-100 text-amber-700" : "bg-indigo-50 text-indigo-600"}`}>
                {remind ? <BellRing size={22} /> : <Landmark size={22} />}
            </span>
            <div className="flex-1 min-w-0">
                <h2 id="joint-title" className="text-[15px] font-extrabold text-slate-900">Conto comune</h2>
                <p className={`text-[13px] ${remind ? "text-amber-800 font-semibold" : "text-slate-500"}`}>
                    {remind
                        ? `Manca l'estratto di ${monthLabel.toLowerCase()}`
                        : lastDate ? `Ultimo movimento importato: ${formatDayLong(lastDate)}` : "Nessun movimento importato"}
                </p>
            </div>
            <Link href="/import"
                className={`inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-2xl text-sm font-bold shrink-0 active:scale-[0.98] transition ${remind ? "bg-amber-500 text-white" : "bg-indigo-50 text-indigo-700"}`}>
                <FileUp size={16} /> Importa
            </Link>
        </section>
    );
}
