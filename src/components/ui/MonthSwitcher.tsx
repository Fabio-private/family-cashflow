"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, subMonths, isSameMonth } from "date-fns";
import { formatMonthLabel } from "@/lib/format";

/** Navigatore mese con frecce grandi (44px) e tap sul mese per tornare a oggi. */
export function MonthSwitcher({ value, onChange, className = "" }: { value: Date; onChange: (d: Date) => void; className?: string }) {
    const isCurrent = isSameMonth(value, new Date());
    return (
        <div className={`flex items-center justify-between gap-1 bg-white rounded-2xl border border-slate-200/70 p-1 ${className}`}>
            <button aria-label="Mese precedente" onClick={() => onChange(subMonths(value, 1))} className="tap-target rounded-xl text-slate-500 active:bg-slate-100 hover:bg-slate-50">
                <ChevronLeft size={20} />
            </button>
            <button onClick={() => onChange(new Date())} className="flex-1 text-center px-2 py-1.5 rounded-xl active:bg-slate-50">
                <span className="block text-[15px] font-bold text-slate-900">{formatMonthLabel(value)}</span>
                {!isCurrent && <span className="block text-[11px] font-semibold text-indigo-600">Torna a oggi</span>}
            </button>
            <button aria-label="Mese successivo" onClick={() => onChange(addMonths(value, 1))} className="tap-target rounded-xl text-slate-500 active:bg-slate-100 hover:bg-slate-50">
                <ChevronRight size={20} />
            </button>
        </div>
    );
}
