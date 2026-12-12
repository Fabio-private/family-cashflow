"use client";

import { useState } from "react";
import { CheckCircle2, Clock, Landmark } from "lucide-react";
import { ConfirmSheet } from "@/components/ui/Sheet";
import { formatDayLong, formatEUR, formatEURCompact } from "@/lib/format";
import { QUOTA_AMOUNT } from "@/lib/rebalance";
import type { FamilyMember } from "@/lib/types";

export interface QuotaRow {
    member: FamilyMember;
    paid: boolean;
    /** Descrizione del conto personale da cui esce la quota, se trovato */
    fromAccount: string | null;
}

interface Props {
    rows: QuotaRow[];
    monthLabel: string;
    date: string;
    toAccount: string;
    busy: boolean;
    onRecord: (memberId: string) => Promise<boolean>;
}

export function QuotaCard({ rows, monthLabel, date, toAccount, busy, onRecord }: Props) {
    const [pending, setPending] = useState<QuotaRow | null>(null);
    const done = rows.filter(r => r.paid).length;

    return (
        <section className="soft-card" aria-labelledby="quote-title">
            <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                    <span className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center">
                        <Landmark size={18} />
                    </span>
                    <h2 id="quote-title" className="text-base font-extrabold text-slate-900">Quote mensili</h2>
                </div>
                <span className="text-sm font-semibold text-slate-500">{done}/{rows.length} versate</span>
            </div>
            <p className="text-sm text-slate-500 mb-3">{formatEUR(QUOTA_AMOUNT)} a testa verso il {toAccount.toLowerCase()}.</p>

            {rows.length === 0 && <p className="text-sm text-slate-500">Servono due adulti per le quote.</p>}

            <ul className="divide-y divide-slate-100">
                {rows.map(r => (
                    <li key={r.member.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">{r.member.name}</p>
                            {r.paid ? (
                                <p className="flex items-center gap-1 text-sm font-semibold text-emerald-600">
                                    <CheckCircle2 size={16} /> Versata
                                </p>
                            ) : (
                                <p className="flex items-center gap-1 text-sm font-semibold text-amber-600">
                                    <Clock size={16} /> Da versare
                                </p>
                            )}
                        </div>
                        {!r.paid && (
                            <button
                                type="button"
                                onClick={() => setPending(r)}
                                disabled={busy}
                                className="btn-secondary min-h-11 px-4 text-sm bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                            >
                                Registra {formatEURCompact(QUOTA_AMOUNT)}
                            </button>
                        )}
                    </li>
                ))}
            </ul>

            <ConfirmSheet
                open={!!pending}
                title={pending ? `Registrare la quota di ${pending.member.name}?` : ""}
                confirmLabel={`Registra ${formatEUR(QUOTA_AMOUNT)}`}
                loading={busy}
                onCancel={() => setPending(null)}
                onConfirm={async () => {
                    if (!pending) return;
                    const ok = await onRecord(pending.member.id);
                    if (ok) setPending(null);
                }}
                message={
                    pending && (
                        <div className="space-y-3">
                            <p>Verrà registrato il versamento della quota di {monthLabel.toLowerCase()}:</p>
                            <dl className="rounded-2xl bg-slate-50 p-3 space-y-1.5">
                                <div className="flex justify-between gap-3"><dt className="text-slate-500">Importo</dt><dd className="font-semibold text-slate-800">{formatEUR(QUOTA_AMOUNT)}</dd></div>
                                <div className="flex justify-between gap-3"><dt className="text-slate-500">Da</dt><dd className="font-semibold text-slate-800 text-right">{pending.fromAccount ?? "Conto personale non trovato"}</dd></div>
                                <div className="flex justify-between gap-3"><dt className="text-slate-500">A</dt><dd className="font-semibold text-slate-800 text-right">{toAccount}</dd></div>
                                <div className="flex justify-between gap-3"><dt className="text-slate-500">Data</dt><dd className="font-semibold text-slate-800 text-right">{formatDayLong(date)}</dd></div>
                            </dl>
                            <p className="text-[13px] text-slate-500">Registralo quando il bonifico è stato fatto davvero.</p>
                        </div>
                    )
                }
            />
        </section>
    );
}
