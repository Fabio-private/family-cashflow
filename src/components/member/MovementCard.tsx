"use client";

import type { FamilyMember, Transaction } from "@/lib/types";
import { classify, KIND_LABEL, accountLabel, type FamilyKind } from "@/lib/familyScope";
import { formatDayShort, formatSigned } from "@/lib/format";

const KIND_TONE: Record<FamilyKind, string> = {
    family: "bg-indigo-50 text-indigo-700",
    kids: "bg-amber-50 text-amber-700",
    cross: "bg-violet-50 text-violet-700",
    shared: "bg-sky-50 text-sky-700",
    income: "bg-emerald-50 text-emerald-700",
    transfer: "bg-emerald-50 text-emerald-700",
    personal: "bg-slate-100 text-slate-600",
};

type MemberLike = Pick<FamilyMember, "id" | "name" | "role">;

/** Nome leggibile di un membro (o "Famiglia" se id nullo). */
export const memberName = (members: MemberLike[], id: string | null | undefined) =>
    id ? members.find(m => m.id === id)?.name ?? "—" : "Famiglia";

/**
 * Card di un movimento: descrizione, categoria, data, chi paga → per chi, conto, importo.
 * Leggibile a 360px, nessuna informazione nascosta su mobile.
 */
export function MovementCard({ t, members, showDate = true, onClick }: {
    t: Transaction;
    members: MemberLike[];
    showDate?: boolean;
    onClick?: () => void;
}) {
    const kind = classify(t, members);
    const content = (
        <>
            <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-900 truncate">{t.description || t.categories?.name || "Movimento"}</p>
                <p className="text-[13px] text-slate-500 truncate">
                    {showDate && <>{formatDayShort(t.date)} · </>}
                    {t.categories?.name ?? "Senza categoria"}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${KIND_TONE[kind]}`}>{KIND_LABEL[kind]}</span>
                    <span className="text-xs font-semibold text-slate-500">
                        {memberName(members, t.payer_id)} → {memberName(members, t.beneficiary_id)}
                    </span>
                    <span className="text-xs font-semibold text-slate-400">· {accountLabel(t.accounts)}</span>
                </div>
            </div>
            <p className={`shrink-0 font-extrabold tabular-nums ${t.type === "income" ? "text-emerald-600" : "text-slate-900"}`}>
                {formatSigned(Number(t.amount), t.type)}
            </p>
        </>
    );
    const cls = "w-full flex items-start gap-3 py-3 text-left";
    return onClick ? (
        <button onClick={onClick} className={`${cls} min-h-11 active:bg-slate-50 rounded-xl`}>{content}</button>
    ) : (
        <div className={cls}>{content}</div>
    );
}
