import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { formatDayShort, formatSigned } from "@/lib/format";
import { accountLabel } from "@/lib/familyScope";
import type { FamilyMember, Transaction } from "@/lib/types";
import { categoryIcon } from "./categoryIcon";

function whoFor(t: Transaction, members: FamilyMember[]): [string, string] {
    const name = (id: string | null | undefined) => members.find(m => m.id === id)?.name;
    const payer = t.payer?.name ?? name(t.payer_id) ?? "—";
    if (t.type === "income") return [payer, accountLabel(t.accounts)];
    const ben = t.beneficiary_id ? (t.beneficiary?.name ?? name(t.beneficiary_id) ?? "—") : "Famiglia";
    return [payer, ben];
}

export function RecentTransactions({ items, members, month }: { items: Transaction[]; members: FamilyMember[]; month: string }) {
    return (
        <section className="soft-card" aria-labelledby="recent-title">
            <div className="flex items-center justify-between gap-2 mb-1">
                <h2 id="recent-title" className="text-base font-extrabold text-slate-900">Ultimi movimenti</h2>
                <Link href={`/transactions?month=${month}`} className="tap-target px-2 -mr-2 rounded-xl text-sm font-semibold text-indigo-600 active:bg-indigo-50">
                    Vedi tutti <ChevronRight size={16} />
                </Link>
            </div>
            {items.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">Nessun movimento questo mese.</p>
            ) : (
                <ul className="divide-y divide-slate-100">
                    {items.map(t => {
                        const Icon = categoryIcon(t.categories?.name, t.description);
                        const income = t.type === "income";
                        const [from, to] = whoFor(t, members);
                        return (
                            <li key={t.id} className="flex items-center gap-3 py-3">
                                <span className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${income ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-600"}`}>
                                    <Icon size={19} />
                                </span>
                                <div className="flex-1 min-w-0">
                                    <p className="text-[15px] font-semibold text-slate-900 truncate">{t.description || t.categories?.name || "Movimento"}</p>
                                    <p className="text-[13px] text-slate-500 truncate flex items-center gap-1">
                                        <span>{formatDayShort(t.date)}</span>
                                        <span aria-hidden>·</span>
                                        <span className="truncate">{from}</span>
                                        <ArrowRight size={12} className="shrink-0" aria-label="per" />
                                        <span className="truncate">{to}</span>
                                    </p>
                                </div>
                                <span className={`text-[15px] font-bold shrink-0 ${income ? "text-emerald-600" : "text-slate-900"}`}>
                                    {formatSigned(Number(t.amount), t.type)}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
