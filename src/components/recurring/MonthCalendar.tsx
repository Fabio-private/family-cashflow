"use client";

import { useMemo } from "react";
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, isToday } from "date-fns";

export interface DayInfo {
    expense: number;
    income: number;
    recurring: number;
}

const WEEKDAYS = ["L", "M", "M", "G", "V", "S", "D"];

/**
 * Calendario mensile compatto e touch: ogni giorno è un bottone ≥ 44px con puntini
 * (indaco = spese, verde = entrate, ambra = ricorrente prevista).
 */
export function MonthCalendar({ month, info, onSelect }: {
    month: Date;
    info: Record<string, DayInfo>;
    onSelect: (dayISO: string) => void;
}) {
    const days = useMemo(() => eachDayOfInterval({
        start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
        end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
    }), [month]);

    return (
        <div>
            <div className="grid grid-cols-7 mb-1">
                {WEEKDAYS.map((d, i) => (
                    <div key={i} className="text-center text-xs font-bold text-slate-400 py-1">{d}</div>
                ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
                {days.map(day => {
                    const iso = format(day, "yyyy-MM-dd");
                    const inMonth = isSameMonth(day, month);
                    if (!inMonth) return <div key={iso} aria-hidden className="min-h-12" />;
                    const d = info[iso];
                    const today = isToday(day);
                    const has = !!d && (d.expense > 0 || d.income > 0 || d.recurring > 0);
                    return (
                        <button key={iso} onClick={() => onSelect(iso)}
                            aria-label={`${format(day, "d")}${has ? ", con movimenti" : ""}`}
                            className={`min-h-12 rounded-xl flex flex-col items-center justify-center gap-1 transition active:scale-95
                                ${today ? "bg-indigo-600 text-white" : has ? "bg-slate-50 text-slate-900" : "text-slate-500"}
                                active:bg-indigo-100`}>
                            <span className="text-sm font-bold leading-none">{format(day, "d")}</span>
                            <span className="flex gap-0.5 h-1.5">
                                {d?.expense ? <span className={`w-1.5 h-1.5 rounded-full ${today ? "bg-white" : "bg-indigo-500"}`} /> : null}
                                {d?.income ? <span className={`w-1.5 h-1.5 rounded-full ${today ? "bg-emerald-200" : "bg-emerald-500"}`} /> : null}
                                {d?.recurring ? <span className={`w-1.5 h-1.5 rounded-full ${today ? "bg-amber-200" : "bg-amber-500"}`} /> : null}
                            </span>
                        </button>
                    );
                })}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs font-semibold text-slate-500">
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-indigo-500" /> Spese</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Entrate</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" /> Ricorrente prevista</span>
            </div>
        </div>
    );
}
