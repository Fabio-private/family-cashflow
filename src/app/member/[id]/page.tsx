"use client";

import { use, useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { ArrowLeft, Inbox, UserX } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import type { FamilyMember, Transaction } from "@/lib/types";
import { classify, isFamilyScope, isSettlement, isSharedAccount, accountLabel, parentsOf } from "@/lib/familyScope";
import { formatEUR, formatEURCompact, monthKey } from "@/lib/format";
import { MonthSwitcher } from "@/components/ui/MonthSwitcher";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";
import { BarList, type BarItem } from "@/components/analytics/BarList";
import { MovementCard } from "@/components/member/MovementCard";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sum = (txs: Transaction[]) => txs.reduce((a, t) => a + Number(t.amount), 0);

function groupBy(txs: Transaction[], keyOf: (t: Transaction) => string): BarItem[] {
    const map = new Map<string, number>();
    for (const t of txs) map.set(keyOf(t), (map.get(keyOf(t)) ?? 0) + Number(t.amount));
    return [...map.entries()].map(([k, v]) => ({ key: k, label: k, value: v })).sort((a, b) => b.value - a.value);
}

export default function MemberPage({ params }: { params: Promise<{ id: string }> }) {
    const { member: currentMember } = useAuth();
    const { id: idParam } = use(params);
    const [month, setMonth] = useState(new Date());
    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    // Chiave dell'ultimo caricamento completato: lo skeleton appare solo cambiando mese
    const [loadedKey, setLoadedKey] = useState<string | null>(null);

    const familyId = currentMember?.family_id;

    const fetchData = useCallback(() => {
        if (!familyId) return;
        const fid = familyId;
        return Promise.all([
            supabase.from("family_members").select("*").eq("family_id", fid),
            supabase
                .from("transactions")
                .select("*, categories(name), accounts(name, owner_id)")
                .eq("family_id", fid)
                .gte("date", format(startOfMonth(month), "yyyy-MM-dd"))
                .lte("date", format(endOfMonth(month), "yyyy-MM-dd"))
                .order("date", { ascending: false }),
        ]).then(([mem, tx]) => {
            setMembers((mem.data as FamilyMember[]) ?? []);
            setTransactions((tx.data as Transaction[]) ?? []);
            setLoadedKey(`${familyId}|${monthKey(month)}`);
        });
    }, [familyId, month]);

    const isLoading = loadedKey !== `${familyId}|${monthKey(month)}`;

    useEffect(() => {
        fetchData();
        const onChange = () => fetchData();
        window.addEventListener("transactions-changed", onChange);
        return () => window.removeEventListener("transactions-changed", onChange);
    }, [fetchData]);

    // Supporta sia /member/<uuid> sia i vecchi URL per nome (/member/fabio)
    const person = useMemo(() => {
        const key = decodeURIComponent(idParam);
        return UUID_RE.test(key)
            ? members.find(m => m.id === key)
            : members.find(m => m.name.toLowerCase() === key.toLowerCase());
    }, [members, idParam]);

    const isAdult = person?.role === "parent";
    const other = useMemo(
        () => (person && isAdult ? parentsOf(members).find(p => p.id !== person.id) : undefined),
        [members, person, isAdult]
    );

    // Movimenti di famiglia che coinvolgono la persona (mai le spese personali)
    const involved = useMemo(() => {
        if (!person) return [];
        return transactions.filter(t =>
            (t.payer_id === person.id || t.beneficiary_id === person.id) &&
            isFamilyScope(t, members) && classify(t, members) !== "personal"
        );
    }, [transactions, members, person]);

    const adult = useMemo(() => {
        if (!person || !isAdult) return null;
        const paid = involved.filter(t => t.payer_id === person.id && t.type === "expense");
        const kidsOrFamily = paid.filter(t => ["family", "kids"].includes(classify(t, members)));
        const cross = involved.filter(t => t.type === "expense" && classify(t, members) === "cross" && !isSettlement(t));
        const settlements = involved.filter(t => t.type === "expense" && isSettlement(t));
        return {
            quotas: sum(involved.filter(t => t.payer_id === person.id && classify(t, members) === "transfer")),
            fromPersonal: sum(kidsOrFamily.filter(t => !isSharedAccount(t.accounts))),
            fromShared: sum(kidsOrFamily.filter(t => isSharedAccount(t.accounts))),
            forOther: sum(cross.filter(t => t.payer_id === person.id && t.beneficiary_id === other?.id)),
            fromOther: sum(cross.filter(t => t.beneficiary_id === person.id && t.payer_id === other?.id)),
            settlementsPaid: sum(settlements.filter(t => t.payer_id === person.id)),
            settlementsReceived: sum(settlements.filter(t => t.payer_id !== person.id)),
        };
    }, [involved, members, person, isAdult, other]);

    const child = useMemo(() => {
        if (!person || isAdult) return null;
        const forMe = involved.filter(t => t.type === "expense" && t.beneficiary_id === person.id);
        return {
            total: sum(forMe),
            count: forMe.length,
            byCategory: groupBy(forMe, t => t.categories?.name ?? "Altro"),
            byPayer: groupBy(forMe, t => isSharedAccount(t.accounts)
                ? accountLabel(t.accounts)
                : members.find(m => m.id === t.payer_id)?.name ?? "Altro"),
        };
    }, [involved, members, person, isAdult]);

    const title = person ? `${person.name} in famiglia` : "In famiglia";

    return (
        <div className="space-y-4 md:space-y-6 animate-up">
            <div className="flex items-center gap-3">
                <Link href="/" aria-label="Torna alla home"
                    className="w-12 h-12 shrink-0 rounded-2xl bg-white border border-slate-200/70 flex items-center justify-center text-slate-600 active:bg-slate-100 hover:bg-slate-50">
                    <ArrowLeft size={22} />
                </Link>
                <div className="min-w-0">
                    <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight truncate">{title}</h1>
                    <p className="text-sm text-slate-500">
                        {person ? (isAdult ? "Quote, spese per la famiglia e tra adulti" : `Quanto si spende per ${person.name}`)
                            : "Contributi alla vita familiare"}
                    </p>
                </div>
            </div>

            <MonthSwitcher value={month} onChange={setMonth} />

            {isLoading ? (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Skeleton className="h-40" /><Skeleton className="h-40" /><Skeleton className="h-64 lg:col-span-2" />
                </div>
            ) : !person ? (
                <div className="soft-card">
                    <EmptyState icon={UserX} title="Membro non trovato" text="Questa persona non fa parte della tua famiglia."
                        action={<Link href="/" className="btn-primary">Torna alla home</Link>} />
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
                    {adult && (
                        <section className="soft-card">
                            <h2 className="section-title mb-3">Il mese di {person.name}</h2>
                            <div className="grid grid-cols-2 gap-3">
                                <Stat label="Quote al conto comune" value={adult.quotas} tone="text-emerald-600" />
                                <Stat label="Per famiglia e figli (suo conto)" value={adult.fromPersonal} />
                                <Stat label="Per famiglia e figli (conto comune)" value={adult.fromShared} />
                                <Stat label={`Spese per ${other?.name ?? "l'altro"}`} value={adult.forOther} />
                                <Stat label={`Ricevute da ${other?.name ?? "l'altro"}`} value={adult.fromOther} />
                                {(adult.settlementsPaid > 0 || adult.settlementsReceived > 0) && (
                                    <Stat label="Pareggi versati / ricevuti"
                                        text={`${formatEURCompact(adult.settlementsPaid)} / ${formatEURCompact(adult.settlementsReceived)}`} />
                                )}
                            </div>
                        </section>
                    )}

                    {child && (
                        <>
                            <section className="soft-card">
                                <h2 className="section-title">Speso per {person.name}</h2>
                                <p className="text-3xl font-extrabold text-slate-900 tabular-nums mt-1">{formatEUR(child.total)}</p>
                                <p className="text-sm text-slate-500">{child.count} spes{child.count === 1 ? "a" : "e"} nel mese</p>
                                {child.byPayer.length > 0 && (
                                    <div className="mt-4">
                                        <h3 className="section-title mb-3">Chi ha pagato</h3>
                                        <BarList items={child.byPayer} color="bg-sky-500" />
                                    </div>
                                )}
                            </section>
                            <section className="soft-card">
                                <h2 className="section-title mb-3">Per categoria</h2>
                                {child.byCategory.length ? <BarList items={child.byCategory} color="bg-amber-500" />
                                    : <p className="text-sm text-slate-500">Nessuna spesa nel mese.</p>}
                            </section>
                        </>
                    )}

                    <section className={`card px-4 py-2 ${adult ? "" : "lg:col-span-2"}`}>
                        <h2 className="section-title pt-2 pb-1">Movimenti del mese</h2>
                        {involved.length === 0 ? (
                            <EmptyState icon={Inbox} title="Nessun movimento"
                                text={`Nessun movimento di famiglia che riguardi ${person.name} in questo mese.`} />
                        ) : (
                            <div className="divide-y divide-slate-100">
                                {involved.map(t => <MovementCard key={t.id} t={t} members={members} />)}
                            </div>
                        )}
                    </section>
                </div>
            )}
        </div>
    );
}

function Stat({ label, value, text, tone = "text-slate-900" }: { label: string; value?: number; text?: string; tone?: string }) {
    return (
        <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-500 leading-snug">{label}</p>
            <p className={`text-lg font-extrabold tabular-nums mt-1 ${tone}`}>{text ?? formatEUR(value ?? 0)}</p>
        </div>
    );
}
