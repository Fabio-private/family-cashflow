"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    Home,
    ListOrdered,
    PieChart,
    CalendarClock,
    CheckCircle2,
    FileUp,
    Users,
    LogOut,
    Plus,
    Wallet,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { MemberAvatar } from "./MemberAvatar";
import { openAddTransaction } from "./BottomNav";

const startsWith = (p: string, base: string) => p === base || p.startsWith(base + "/");

const menuItems = [
    { icon: Home, href: "/", label: "Home", match: (p: string) => p === "/" },
    { icon: ListOrdered, href: "/transactions", label: "Movimenti", match: (p: string) => startsWith(p, "/transactions") },
    { icon: PieChart, href: "/analytics", label: "Analisi", match: (p: string) => startsWith(p, "/analytics") },
    { icon: CalendarClock, href: "/calendar", label: "Calendario", match: (p: string) => startsWith(p, "/calendar") },
    { icon: FileUp, href: "/import", label: "Importa estratto", match: (p: string) => startsWith(p, "/import") },
    { icon: CheckCircle2, href: "/reconciliation", label: "Confronto", match: (p: string) => startsWith(p, "/reconciliation") },
    { icon: Users, href: "/share", label: "Famiglia", match: (p: string) => startsWith(p, "/share") },
];

/** Barra laterale fissa, solo desktop (da md in su). */
export function Sidebar() {
    const pathname = usePathname() || "/";
    const { member, signOut } = useAuth();

    return (
        <aside className="hidden md:flex fixed left-0 top-0 h-dvh w-24 bg-white border-r border-slate-200/70 flex-col items-center py-6 z-40">
            <Link href="/" aria-label="Home" className="mb-5">
                <span className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-indigo-600/20">
                    <Wallet size={24} strokeWidth={2.5} />
                </span>
            </Link>

            <button
                type="button"
                onClick={openAddTransaction}
                aria-label="Aggiungi operazione"
                title="Aggiungi operazione"
                className="mb-5 w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center hover:bg-indigo-100 active:scale-95 transition"
            >
                <Plus size={24} strokeWidth={2.75} />
            </button>

            <nav aria-label="Navigazione principale" className="flex-1 flex flex-col gap-1 w-full px-2 overflow-y-auto no-scrollbar">
                {menuItems.map((item) => {
                    const Icon = item.icon;
                    const active = item.match(pathname);
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={`flex flex-col items-center gap-1 py-2.5 rounded-2xl transition-colors ${active ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"}`}
                        >
                            <Icon size={22} strokeWidth={active ? 2.5 : 2} />
                            <span className={`text-xs leading-tight text-center ${active ? "font-bold" : "font-semibold"}`}>{item.label}</span>
                        </Link>
                    );
                })}
            </nav>

            <div className="mt-4 flex flex-col gap-2 items-center">
                <Link href="/share" title={member?.name ? `Profilo: ${member.name}` : "Profilo"} className="rounded-2xl">
                    <MemberAvatar name={member?.name} role={member?.role} size="md" />
                </Link>
                <button
                    type="button"
                    onClick={signOut}
                    title="Cambia profilo"
                    aria-label="Cambia profilo"
                    className="tap-target rounded-2xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                >
                    <LogOut size={20} />
                </button>
            </div>
        </aside>
    );
}
