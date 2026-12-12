"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle2, ChevronDown, Scale } from "lucide-react";
import { ConfirmSheet } from "@/components/ui/Sheet";
import { formatEUR, formatEURCompact, formatDayLong } from "@/lib/format";
import { debtOf, type ParentShare, type RebalanceResult } from "@/lib/rebalance";
import type { FamilyMember } from "@/lib/types";

export interface SettlementPreview {
    /** Importo del movimento tecnico che verrà registrato (2× il debito) */
    amount: number;
    /** Debito "reale" da passare di mano */
    realDebt: number;
    date: string;
    accountName: string;
    categoryName: string;
    description: string;
}

interface Props {
    rebalance: RebalanceResult<FamilyMember> | null;
    monthLabel: string;
    preview: SettlementPreview | { error: string } | null;
    busy: boolean;
    onConfirm: () => Promise<boolean>;
}

export function SettlementCard({ rebalance, monthLabel, preview, busy, onConfirm }: Props) {
    const [open, setOpen] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const debt = debtOf(rebalance);

    return (
        <section className="soft-card overflow-hidden" aria-labelledby="pareggio-title">
            <div className="flex items-center gap-2 mb-3">
                <span className="w-9 h-9 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center">
                    <Scale size={18} />
                </span>
                <h2 id="pareggio-title" className="text-base font-extrabold text-slate-900">Pareggio di {monthLabel.toLowerCase()}</h2>
            </div>

            {debt ? (
                <>
                    <div className="flex items-center gap-2 text-lg font-bold text-slate-700">
                        <span className="truncate">{debt.debtor.name}</span>
                        <ArrowRight size={20} className="text-violet-500 shrink-0" aria-label="deve a" />
                        <span className="truncate">{debt.creditor.name}</span>
                    </div>
                    <p className="text-4xl font-extrabold text-slate-900 tracking-tight mt-1">{formatEUR(debt.amount)}</p>
                    <p className="text-sm text-slate-500 mt-1">
                        {debt.debtor.name} deve dare {formatEUR(debt.amount)} a {debt.creditor.name} per pareggiare il mese.
                    </p>
                </>
            ) : (
                <div className="flex items-center gap-3 py-1">
                    <CheckCircle2 size={36} className="text-emerald-500 shrink-0" />
                    <div>
                        <p className="text-2xl font-extrabold text-slate-900">Siete in pari ✓</p>
                        <p className="text-sm text-slate-500">
                            {rebalance ? "Nessun conguaglio da fare questo mese." : "Nessuna spesa condivisa registrata questo mese."}
                        </p>
                    </div>
                </div>
            )}

            {rebalance && (
                <>
                    <button
                        type="button"
                        onClick={() => setOpen(o => !o)}
                        aria-expanded={open}
                        className="mt-3 w-full min-h-11 flex items-center justify-between rounded-2xl bg-slate-50 px-4 text-sm font-semibold text-slate-600 active:bg-slate-100"
                    >
                        {open ? "Nascondi dettaglio" : "Quanto ha messo ciascuno"}
                        <ChevronDown size={18} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                    </button>
                    {open && (
                        <div className="mt-3 grid grid-cols-2 gap-3">
                            <ShareColumn share={rebalance.a} otherName={rebalance.b.member.name} />
                            <ShareColumn share={rebalance.b} otherName={rebalance.a.member.name} />
                            <p className="col-span-2 text-[13px] text-slate-500 leading-snug">
                                Il pareggio è metà della differenza tra quanto ha messo ciascuno. Le spese pagate dal conto
                                comune o con i buoni pasto non contano: sono già soldi di tutti e due.
                            </p>
                        </div>
                    )}
                </>
            )}

            {debt && (
                <button
                    type="button"
                    onClick={() => setConfirming(true)}
                    disabled={busy}
                    className="btn-primary w-full mt-4 bg-violet-600 hover:bg-violet-700"
                >
                    <CheckCircle2 size={20} /> Segna come pareggiato
                </button>
            )}

            <ConfirmSheet
                open={confirming}
                title="Segnare il mese come pareggiato?"
                confirmLabel="Sì, registra il pareggio"
                loading={busy}
                onCancel={() => setConfirming(false)}
                onConfirm={async () => {
                    const ok = await onConfirm();
                    if (ok) setConfirming(false);
                }}
                message={
                    debt && preview && !("error" in preview) ? (
                        <div className="space-y-3">
                            <p>
                                Fai questo passo dopo che <b>{debt.debtor.name}</b> ha dato davvero{" "}
                                <b>{formatEUR(preview.realDebt)}</b> a <b>{debt.creditor.name}</b>.
                            </p>
                            <dl className="rounded-2xl bg-slate-50 p-3 space-y-1.5">
                                <Row label="Movimento" value={preview.description} />
                                <Row label="Importo registrato" value={formatEUR(preview.amount)} />
                                <Row label="Data" value={formatDayLong(preview.date)} />
                                <Row label="Conto" value={preview.accountName} />
                                <Row label="Da → a" value={`${debt.debtor.name} → ${debt.creditor.name}`} />
                                <Row label="Categoria" value={preview.categoryName} />
                            </dl>
                            <p className="text-[13px] text-slate-500">
                                L&apos;importo registrato è il doppio del debito perché il calcolo conta a metà i pagamenti
                                tra voi due: così il saldo del mese torna a zero.
                            </p>
                        </div>
                    ) : (
                        <p className="text-rose-600">{preview && "error" in preview ? preview.error : "Niente da pareggiare."}</p>
                    )
                }
            />
        </section>
    );
}

function Row({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between gap-3">
            <dt className="text-slate-500">{label}</dt>
            <dd className="font-semibold text-slate-800 text-right">{value}</dd>
        </div>
    );
}

function ShareColumn({ share, otherName }: { share: ParentShare<FamilyMember>; otherName: string }) {
    const lines: [string, number][] = [
        ["Quote al conto comune", share.contributions],
        ["Spese comuni da conto suo", share.paidCommon],
        [`Spese per ${otherName}`, share.paidForOther],
    ];
    if (share.settlementsPaid > 0) lines.push(["Pareggi già fatti", share.settlementsPaid]);
    return (
        <div className="rounded-2xl border border-slate-200/70 p-3">
            <p className="font-bold text-slate-900">{share.member.name}</p>
            <ul className="mt-2 space-y-2">
                {lines.map(([l, v]) => (
                    <li key={l} className="text-[13px] leading-tight">
                        <span className="block text-slate-500">{l}</span>
                        <span className="font-semibold text-slate-800">{formatEURCompact(v)}</span>
                    </li>
                ))}
            </ul>
            <p className="mt-2 pt-2 border-t border-slate-100 text-sm">
                <span className="text-slate-500">Totale </span>
                <span className="font-extrabold text-slate-900">{formatEUR(share.total)}</span>
            </p>
        </div>
    );
}
