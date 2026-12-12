import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";
import { formatEURCompact } from "@/lib/format";
import type { BeneficiaryRow } from "./stats";

export function BeneficiaryBreakdown({ rows }: { rows: BeneficiaryRow[] }) {
    const max = Math.max(1, ...rows.map(r => r.value));
    return (
        <section className="soft-card" aria-labelledby="ben-title">
            <h2 id="ben-title" className="text-base font-extrabold text-slate-900">Per chi spendiamo</h2>
            <p className="text-sm text-slate-500 mb-2">Spese del mese per beneficiario</p>

            {rows.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">Nessuna spesa questo mese.</p>
            ) : (
                <ul className="-mx-2">
                    {rows.map(r => {
                        const content = (
                            <>
                                <span className="w-9 h-9 shrink-0 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                                    {r.memberId ? r.label.replace(/^Conto comune → /, "").charAt(0) : <Users size={18} />}
                                </span>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-baseline justify-between gap-2">
                                        <span className="text-[15px] font-semibold text-slate-800 truncate">{r.label}</span>
                                        <span className="text-[15px] font-bold text-slate-900 shrink-0">{formatEURCompact(r.value)}</span>
                                    </div>
                                    {r.sublabel && <p className="text-[12px] text-slate-500 truncate">{r.sublabel}</p>}
                                    <div className="h-1.5 mt-1 rounded-full bg-slate-100 overflow-hidden">
                                        <div className="h-full rounded-full bg-indigo-400" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
                                    </div>
                                </div>
                                {r.memberId && <ChevronRight size={18} className="text-slate-300 shrink-0" />}
                            </>
                        );
                        const cls = "flex items-center gap-3 min-h-14 px-2 py-2 rounded-2xl";
                        return (
                            <li key={r.key}>
                                {r.memberId ? (
                                    <Link href={`/member/${r.memberId}`} className={`${cls} active:bg-slate-50`}>{content}</Link>
                                ) : (
                                    <div className={cls}>{content}</div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
