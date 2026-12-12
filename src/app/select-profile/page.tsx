"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, ChevronDown, Wallet, RefreshCw, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { FamilyMember } from "@/lib/types";
import { MemberAvatar, ROLE_LABEL } from "@/components/MemberAvatar";
import { EmptyState, Skeleton } from "@/components/ui/EmptyState";

type FamilyRow = { id: string; name: string };
type Group = { id: string; name: string | null; parents: FamilyMember[]; others: FamilyMember[] };

const ROLE_ORDER: Record<string, number> = { parent: 0, child: 1, pet: 2 };

export default function SelectProfilePage() {
    const { member: current, selectMember } = useAuth();
    const router = useRouter();
    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [families, setFamilies] = useState<FamilyRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [showAll, setShowAll] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            setFailed(false);
            const [mRes, fRes] = await Promise.all([
                supabase.from("family_members").select("*").order("name"),
                supabase.from("families").select("id, name"),
            ]);
            if (cancelled) return;
            if (mRes.error) {
                console.error("Errore caricamento membri:", mRes.error);
                setFailed(true);
            } else {
                setMembers((mRes.data || []) as FamilyMember[]);
            }
            // La tabella families può non essere leggibile: in quel caso raggruppiamo solo per id
            if (!fRes.error && fRes.data) setFamilies(fRes.data as FamilyRow[]);
            setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [reloadKey]);

    const groups = useMemo<Group[]>(() => {
        const byFamily = new Map<string, FamilyMember[]>();
        for (const m of members) {
            const key = m.family_id || "_";
            byFamily.set(key, [...(byFamily.get(key) || []), m]);
        }
        const sortRole = (a: FamilyMember, b: FamilyMember) =>
            (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) || a.name.localeCompare(b.name);
        return [...byFamily.entries()]
            .map(([id, list]) => ({
                id,
                name: families.find(f => f.id === id)?.name ?? null,
                parents: list.filter(m => m.role === "parent").sort(sortRole),
                others: list.filter(m => m.role !== "parent").sort(sortRole),
            }))
            // Prima la famiglia del profilo attivo (se c'è), poi quelle con più genitori
            .sort((a, b) =>
                Number(b.id === current?.family_id) - Number(a.id === current?.family_id) ||
                b.parents.length - a.parents.length);
    }, [members, families, current?.family_id]);

    const hasOthers = groups.some(g => g.others.length > 0);
    const multiFamily = groups.length > 1;

    const handleSelect = (m: FamilyMember) => {
        selectMember(m);
        router.replace("/");
    };

    return (
        <div className="min-h-dvh bg-[#f1f5f9] px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+2rem)]">
            <div className="w-full max-w-md mx-auto animate-up">
                <div className="mb-8">
                    <span className="inline-flex w-14 h-14 rounded-3xl bg-indigo-600 text-white items-center justify-center shadow-lg shadow-indigo-600/25 mb-5">
                        <Wallet size={26} strokeWidth={2.5} />
                    </span>
                    <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Chi sta usando l&apos;app?</h1>
                    <p className="text-base text-slate-500 mt-1.5">Tocca il tuo profilo per entrare in Cashflow di Famiglia.</p>
                </div>

                {loading ? (
                    <div className="space-y-3">
                        <Skeleton className="h-24" />
                        <Skeleton className="h-24" />
                    </div>
                ) : failed ? (
                    <div className="soft-card">
                        <EmptyState
                            icon={RefreshCw}
                            title="Impossibile caricare i profili"
                            text="Controlla la connessione e riprova."
                            action={<button className="btn-primary" onClick={() => setReloadKey(k => k + 1)}>Riprova</button>}
                        />
                    </div>
                ) : members.length === 0 ? (
                    <div className="soft-card">
                        <EmptyState icon={Users} title="Nessun profilo trovato" text="Non ci sono membri della famiglia nel database." />
                    </div>
                ) : (
                    <div className="space-y-8">
                        {groups.map(g => {
                            // Se una famiglia non ha genitori, mostriamo comunque tutti i suoi membri
                            const main = g.parents.length > 0 ? g.parents : g.others;
                            const extra = g.parents.length > 0 ? g.others : [];
                            return (
                                <section key={g.id}>
                                    {multiFamily && (
                                        <h2 className="section-title mb-3">{g.name || "Famiglia"}</h2>
                                    )}
                                    <div className="space-y-3">
                                        {main.map(m => (
                                            <ProfileCard key={m.id} m={m} active={m.id === current?.id} onSelect={handleSelect} />
                                        ))}
                                    </div>
                                    {showAll && extra.length > 0 && (
                                        <div className="mt-3 card divide-y divide-slate-100 overflow-hidden">
                                            {extra.map(m => (
                                                <button
                                                    key={m.id}
                                                    onClick={() => handleSelect(m)}
                                                    className="w-full flex items-center gap-3 px-4 min-h-16 text-left active:bg-slate-50"
                                                >
                                                    <MemberAvatar name={m.name} role={m.role} size="md" />
                                                    <span className="flex-1 min-w-0">
                                                        <span className="block font-bold text-slate-800 truncate">{m.name}</span>
                                                        <span className="block text-sm text-slate-500">{ROLE_LABEL[m.role] ?? "Membro"}</span>
                                                    </span>
                                                    <ChevronRight size={20} className="text-slate-300" />
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </section>
                            );
                        })}

                        {hasOthers && (
                            <button
                                onClick={() => setShowAll(v => !v)}
                                className="w-full flex items-center justify-center gap-1.5 min-h-12 text-sm font-semibold text-slate-500 rounded-2xl active:bg-slate-200/60"
                            >
                                {showAll ? "Mostra solo i genitori" : "Mostra tutti i profili"}
                                <ChevronDown size={18} className={`transition-transform ${showAll ? "rotate-180" : ""}`} />
                            </button>
                        )}
                    </div>
                )}

                <p className="mt-10 text-center text-xs text-slate-400">
                    Il profilo resta salvato su questo telefono. Puoi cambiarlo da Altro → Profilo.
                </p>
            </div>
        </div>
    );
}

function ProfileCard({ m, active, onSelect }: { m: FamilyMember; active: boolean; onSelect: (m: FamilyMember) => void }) {
    return (
        <button
            onClick={() => onSelect(m)}
            className={`w-full flex items-center gap-4 p-4 min-h-24 rounded-3xl bg-white border text-left shadow-sm transition active:scale-[0.98] active:bg-slate-50 ${active ? "border-indigo-300 ring-4 ring-indigo-100" : "border-slate-200/70"}`}
        >
            <MemberAvatar name={m.name} role={m.role} size="xl" />
            <span className="flex-1 min-w-0">
                <span className="block text-xl font-extrabold text-slate-900 truncate">{m.name}</span>
                <span className="block text-sm font-medium text-slate-500 mt-0.5">
                    {active ? "Profilo attuale" : ROLE_LABEL[m.role] ?? "Membro"}
                </span>
            </span>
            <span className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <ChevronRight size={22} />
            </span>
        </button>
    );
}
