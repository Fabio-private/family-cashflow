"use client";

import type { Transaction } from "@/lib/types";
import { formatSigned } from "@/lib/format";
import { accountLabel } from "@/lib/familyScope";
import { initialOf } from "./helpers";

const TONES = [
    "bg-indigo-100 text-indigo-700",
    "bg-amber-100 text-amber-700",
    "bg-sky-100 text-sky-700",
    "bg-violet-100 text-violet-700",
    "bg-teal-100 text-teal-700",
    "bg-orange-100 text-orange-700",
    "bg-pink-100 text-pink-700",
    "bg-lime-100 text-lime-800",
];

const toneOf = (key: string) => {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    return TONES[h % TONES.length];
};

export type TxWithNames = Transaction & {
    payer?: { id: string; name: string } | null;
    beneficiary?: { id: string; name: string } | null;
};

export function txSubtitle(t: TxWithNames) {
    const payer = t.payer?.name ?? "—";
    const acc = accountLabel(t.accounts);
    if (t.type === "income") return `${payer} · ${acc}`;
    return `${payer} → ${t.beneficiary?.name ?? "Famiglia"} · ${acc}`;
}

export function TransactionRow({ tx, personal, onOpen }: { tx: TxWithNames; personal?: boolean; onOpen: (t: TxWithNames) => void }) {
    const catName = tx.categories?.name ?? "Altro";
    const income = tx.type === "income";
    return (
        <button
            type="button"
            onClick={() => onOpen(tx)}
            className="w-full min-h-16 flex items-center gap-3 px-4 py-3 text-left active:bg-slate-50 transition-colors"
        >
            <span aria-hidden className={`w-10 h-10 shrink-0 rounded-2xl flex items-center justify-center text-base font-extrabold ${income ? "bg-emerald-100 text-emerald-700" : toneOf(catName)}`}>
                {initialOf(catName)}
            </span>
            <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold text-slate-900 truncate">
                    {tx.description || catName}
                </span>
                <span className="block text-xs text-slate-500 truncate">
                    {catName} · {txSubtitle(tx)}
                    {personal && <span className="ml-1 font-semibold text-amber-700">· Personale</span>}
                </span>
            </span>
            <span className={`shrink-0 text-[15px] font-bold tabular-nums ${income ? "text-emerald-600" : "text-rose-600"}`}>
                {formatSigned(Number(tx.amount), tx.type)}
            </span>
        </button>
    );
}
