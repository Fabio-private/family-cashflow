"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatEURCompact } from "@/lib/format";
import { categoryIcon } from "./categoryIcon";
import type { CategorySlice } from "./stats";

const CategoryPieChart = dynamic(() => import("../CategoryPieChart"), {
    ssr: false,
    loading: () => <div className="w-32 h-32 rounded-full bg-slate-100 animate-pulse" />,
});

const INITIAL = 6;

export function CategoryBreakdown({
    slices,
    donut,
    total,
    month,
}: {
    slices: CategorySlice[];
    donut: { name: string; value: number; color: string }[];
    total: number;
    month: string;
}) {
    const [showAll, setShowAll] = useState(false);
    const visible = showAll ? slices : slices.slice(0, INITIAL);
    return (
        <section className="soft-card" aria-labelledby="cat-title">
            <h2 id="cat-title" className="text-base font-extrabold text-slate-900">Dove vanno i soldi</h2>
            <p className="text-sm text-slate-500">Spese famiglia per categoria</p>

            {slices.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">Nessuna spesa famiglia questo mese.</p>
            ) : (
                <>
                    <div className="flex items-center gap-4 my-3">
                        <div className="relative w-32 h-32 shrink-0">
                            <CategoryPieChart data={donut} size={128} />
                            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                <span className="text-[12px] text-slate-500">Totale</span>
                                <span className="text-base font-extrabold text-slate-900">{formatEURCompact(total)}</span>
                            </div>
                        </div>
                        <p className="text-sm text-slate-500">
                            La voce più grande è <b className="text-slate-800">{slices[0].name}</b>, il{" "}
                            {Math.round(slices[0].pct)}% del totale.
                        </p>
                    </div>
                    <ul className="-mx-2">
                        {visible.map(s => {
                            const Icon = categoryIcon(s.name);
                            const href = `/transactions?${s.id ? `category=${encodeURIComponent(s.id)}&` : ""}month=${month}`;
                            return (
                                <li key={s.id ?? "none"}>
                                    <Link href={href} className="flex items-center gap-3 min-h-14 px-2 py-2 rounded-2xl active:bg-slate-50">
                                        <span className="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center" style={{ backgroundColor: `${s.color}1f`, color: s.color }}>
                                            <Icon size={18} />
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-baseline justify-between gap-2">
                                                <span className="text-[15px] font-semibold text-slate-800 truncate">{s.name}</span>
                                                <span className="text-[15px] font-bold text-slate-900 shrink-0">{formatEURCompact(s.value)}</span>
                                            </div>
                                            <div className="flex items-center gap-2 mt-1">
                                                <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                                    <div className="h-full rounded-full" style={{ width: `${Math.max(2, s.pct)}%`, backgroundColor: s.color }} />
                                                </div>
                                                <span className="text-[12px] font-semibold text-slate-500 w-9 text-right">{Math.round(s.pct)}%</span>
                                            </div>
                                        </div>
                                        <ChevronRight size={18} className="text-slate-300 shrink-0" />
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                    {slices.length > INITIAL && (
                        <button type="button" onClick={() => setShowAll(v => !v)} className="w-full min-h-11 mt-1 rounded-2xl text-sm font-semibold text-indigo-600 active:bg-indigo-50">
                            {showAll ? "Mostra meno" : `Mostra tutte (${slices.length})`}
                        </button>
                    )}
                </>
            )}
        </section>
    );
}
