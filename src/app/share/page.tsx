"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    CalendarClock,
    CheckCircle2,
    FileUp,
    ChevronRight,
    Copy,
    LogOut,
    PieChart,
    RefreshCw,
    UserRound,
    Users,
    type LucideIcon,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import type { FamilyMember, MemberRole } from "@/lib/types";
import { MemberAvatar, ROLE_LABEL } from "@/components/MemberAvatar";
import { Sheet, ConfirmSheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/EmptyState";

type Family = { id: string; name: string; join_code: string | null };

const ROLES: { value: MemberRole; label: string; hint: string }[] = [
    { value: "parent", label: "Genitore", hint: "Adulto che paga e versa la quota sul conto comune." },
    { value: "child", label: "Figlio", hint: "Le spese per lui/lei contano come spese per i figli." },
    { value: "pet", label: "Animale", hint: "Come i figli: spese di famiglia per l'animale." },
];

const ROLE_TONE: Record<MemberRole, string> = {
    parent: "bg-indigo-50 text-indigo-700",
    child: "bg-emerald-50 text-emerald-700",
    pet: "bg-amber-50 text-amber-800",
};

const ROLE_ORDER: Record<string, number> = { parent: 0, child: 1, pet: 2 };

export default function FamilyPage() {
    const { member, signOut, refreshMember } = useAuth();
    const router = useRouter();
    const toast = useToast();

    const [family, setFamily] = useState<Family | null>(null);
    const [members, setMembers] = useState<FamilyMember[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [editing, setEditing] = useState<FamilyMember | null>(null);
    const [draftRole, setDraftRole] = useState<MemberRole>("child");
    const [saving, setSaving] = useState(false);
    const [confirmExit, setConfirmExit] = useState(false);

    const familyId = member?.family_id;

    useEffect(() => {
        if (!familyId) return;
        let cancelled = false;
        (async () => {
            setIsLoading(true);
            const [fRes, mRes] = await Promise.all([
                supabase.from("families").select("id, name, join_code").eq("id", familyId).maybeSingle(),
                supabase.from("family_members").select("*").eq("family_id", familyId),
            ]);
            if (cancelled) return;
            if (fRes.data) setFamily(fRes.data as Family);
            if (mRes.error) toast("Impossibile caricare i membri della famiglia", "error");
            if (mRes.data) {
                setMembers(
                    (mRes.data as FamilyMember[]).sort(
                        (a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) || a.name.localeCompare(b.name)
                    )
                );
            }
            setIsLoading(false);
        })();
        return () => { cancelled = true; };
    }, [familyId, toast]);

    const copyJoinCode = async () => {
        const code = family?.join_code;
        if (!code) return;
        try {
            await navigator.clipboard.writeText(code);
            toast("Codice copiato", "success");
        } catch {
            toast(`Codice: ${code}`, "info");
        }
    };

    const openEdit = (m: FamilyMember) => {
        setEditing(m);
        setDraftRole(m.role || "child");
    };

    const saveRole = async () => {
        if (!editing) return;
        if (draftRole === editing.role) {
            setEditing(null);
            return;
        }
        if (editing.role === "parent" && draftRole !== "parent" && members.filter(m => m.role === "parent").length <= 1) {
            toast("Serve almeno un genitore nella famiglia", "error");
            return;
        }
        setSaving(true);
        const { error } = await supabase.from("family_members").update({ role: draftRole }).eq("id", editing.id);
        setSaving(false);
        if (error) {
            toast("Errore nel salvataggio del ruolo", "error");
            return;
        }
        setMembers(prev => prev.map(m => (m.id === editing.id ? { ...m, role: draftRole } : m)));
        if (editing.id === member?.id) void refreshMember();
        toast(`${editing.name}: ruolo aggiornato a ${ROLE_LABEL[draftRole]}`, "success");
        setEditing(null);
    };

    const parents = members.filter(m => m.role === "parent").length;
    const others = members.length - parents;

    return (
        <div className="max-w-2xl mx-auto space-y-6 animate-up">
            {/* Header */}
            <header>
                <p className="text-sm font-semibold text-indigo-600">Famiglia &amp; impostazioni</p>
                {isLoading && !family ? (
                    <Skeleton className="h-9 w-56 mt-1" />
                ) : (
                    <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mt-0.5">
                        {family?.name || "La tua famiglia"}
                    </h1>
                )}
                {!isLoading && members.length > 0 && (
                    <p className="text-sm text-slate-500 mt-1">
                        {parents} {parents === 1 ? "genitore" : "genitori"}
                        {others > 0 && ` · ${others} tra figli e animali`}
                    </p>
                )}
            </header>

            {/* Profilo attivo */}
            <section>
                <h2 className="section-title mb-2 px-1">Profilo</h2>
                <div className="soft-card">
                    <div className="flex items-center gap-3">
                        <MemberAvatar name={member?.name} role={member?.role} size="lg" />
                        <div className="min-w-0 flex-1">
                            <p className="text-sm text-slate-500">Stai usando l&apos;app come</p>
                            <p className="text-xl font-extrabold text-slate-900 truncate">{member?.name}</p>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 mt-4">
                        <button className="btn-secondary" onClick={() => router.push("/select-profile")}>
                            <RefreshCw size={18} /> Cambia profilo
                        </button>
                        <button
                            className="inline-flex items-center justify-center gap-2 min-h-12 px-5 rounded-2xl bg-rose-50 text-rose-600 font-bold text-[15px] active:scale-[0.98] active:bg-rose-100 transition"
                            onClick={() => setConfirmExit(true)}
                        >
                            <LogOut size={18} /> Esci
                        </button>
                    </div>
                </div>
            </section>

            {/* Strumenti */}
            <section>
                <h2 className="section-title mb-2 px-1">Strumenti</h2>
                <div className="card divide-y divide-slate-100 overflow-hidden">
                    <ToolLink href="/import" icon={FileUp} tone="bg-indigo-50 text-indigo-600"
                        title="Importa estratto conto comune" text="Carica l'Excel Fideuram: spese categorizzate in automatico" />
                    <ToolLink href="/calendar" icon={CalendarClock} tone="bg-violet-50 text-violet-600"
                        title="Calendario e ricorrenti" text="Spese fisse, quote mensili e scadenze" />
                    <ToolLink href="/reconciliation" icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600"
                        title="Confronto avanzato" text="Riconcilia un estratto conto movimento per movimento" />
                    <ToolLink href="/analytics" icon={PieChart} tone="bg-sky-50 text-sky-600"
                        title="Analisi" text="Dove vanno i soldi di famiglia" />
                </div>
            </section>

            {/* Membri */}
            <section>
                <div className="flex items-end justify-between mb-2 px-1">
                    <h2 className="section-title">Membri</h2>
                    <span className="text-xs text-slate-400">Tocca per cambiare ruolo</span>
                </div>
                <div className="card divide-y divide-slate-100 overflow-hidden">
                    {isLoading ? (
                        [1, 2, 3].map(i => (
                            <div key={i} className="flex items-center gap-3 px-4 py-3">
                                <Skeleton className="w-11 h-11" />
                                <div className="flex-1 space-y-2">
                                    <Skeleton className="h-4 w-1/3" />
                                    <Skeleton className="h-3 w-1/5" />
                                </div>
                            </div>
                        ))
                    ) : members.length === 0 ? (
                        <div className="flex items-center gap-3 px-4 py-5 text-slate-500">
                            <Users size={20} /> Nessun membro trovato.
                        </div>
                    ) : (
                        members.map(m => (
                            <button
                                key={m.id}
                                onClick={() => openEdit(m)}
                                className="w-full flex items-center gap-3 px-4 min-h-[68px] text-left active:bg-slate-50 transition-colors"
                            >
                                <MemberAvatar name={m.name} role={m.role} size="md" />
                                <span className="flex-1 min-w-0">
                                    <span className="flex items-center gap-2">
                                        <span className="font-bold text-slate-900 truncate">{m.name}</span>
                                        {m.id === member?.id && (
                                            <span className="text-xs font-semibold text-indigo-600">(tu)</span>
                                        )}
                                    </span>
                                    <span className={`inline-block mt-1 px-2 py-0.5 rounded-lg text-xs font-semibold ${ROLE_TONE[m.role] ?? "bg-slate-100 text-slate-600"}`}>
                                        {ROLE_LABEL[m.role] ?? "Membro"}
                                    </span>
                                </span>
                                <ChevronRight size={20} className="text-slate-300 shrink-0" />
                            </button>
                        ))
                    )}
                </div>
            </section>

            {/* Codice invito */}
            {family?.join_code && (
                <section>
                    <h2 className="section-title mb-2 px-1">Codice invito</h2>
                    <button
                        onClick={copyJoinCode}
                        className="w-full soft-card flex items-center justify-between gap-3 text-left active:bg-slate-50"
                    >
                        <span className="min-w-0">
                            <span className="block text-sm text-slate-500">Per collegare un nuovo dispositivo</span>
                            <span className="block font-mono text-2xl font-bold tracking-[0.15em] text-slate-900 mt-0.5 truncate">
                                {family.join_code}
                            </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0 min-h-11 px-4 rounded-2xl bg-indigo-50 text-indigo-700 font-bold text-sm">
                            <Copy size={16} /> Copia
                        </span>
                    </button>
                </section>
            )}

            {/* Sheet cambio ruolo */}
            <Sheet
                open={!!editing}
                onClose={() => setEditing(null)}
                title={editing?.name}
                subtitle="Ruolo in famiglia"
                size="sm"
                footer={
                    <div className="flex flex-col gap-2">
                        <button className="btn-primary w-full" onClick={saveRole} disabled={saving}>
                            {saving ? "Salvataggio…" : "Salva"}
                        </button>
                        {editing && (
                            <Link href={`/member/${editing.id}`} className="btn-secondary w-full" onClick={() => setEditing(null)}>
                                <UserRound size={18} /> Apri scheda di {editing.name}
                            </Link>
                        )}
                    </div>
                }
            >
                <div role="radiogroup" aria-label="Ruolo" className="space-y-2">
                    {ROLES.map(r => {
                        const selected = draftRole === r.value;
                        return (
                            <button
                                key={r.value}
                                role="radio"
                                aria-checked={selected}
                                onClick={() => setDraftRole(r.value)}
                                className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border-2 text-left transition ${selected ? "border-indigo-600 bg-indigo-50" : "border-slate-200 bg-white active:bg-slate-50"}`}
                            >
                                <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? "border-indigo-600" : "border-slate-300"}`}>
                                    {selected && <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />}
                                </span>
                                <span className="min-w-0">
                                    <span className={`block font-bold ${selected ? "text-indigo-700" : "text-slate-800"}`}>{r.label}</span>
                                    <span className="block text-sm text-slate-500">{r.hint}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>
            </Sheet>

            <ConfirmSheet
                open={confirmExit}
                title="Uscire dal profilo?"
                message="Su questo telefono non sarà più selezionato nessun profilo. I dati restano salvati."
                confirmLabel="Esci"
                danger
                onCancel={() => setConfirmExit(false)}
                onConfirm={() => {
                    setConfirmExit(false);
                    signOut();
                }}
            />
        </div>
    );
}

function ToolLink({ href, icon: Icon, tone, title, text }: {
    href: string; icon: LucideIcon; tone: string; title: string; text: ReactNode;
}) {
    return (
        <Link href={href} className="flex items-center gap-3 px-4 min-h-[72px] active:bg-slate-50 transition-colors">
            <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${tone}`}>
                <Icon size={22} />
            </span>
            <span className="flex-1 min-w-0">
                <span className="block font-bold text-slate-900">{title}</span>
                <span className="block text-sm text-slate-500 truncate">{text}</span>
            </span>
            <ChevronRight size={20} className="text-slate-300 shrink-0" />
        </Link>
    );
}
