"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, ListOrdered, PieChart, Plus, Menu, type LucideIcon } from "lucide-react";

export const OPEN_ADD_TRANSACTION_EVENT = "open-add-transaction";

export function openAddTransaction() {
    window.dispatchEvent(new CustomEvent(OPEN_ADD_TRANSACTION_EVENT));
}

type NavItem = { icon: LucideIcon; href: string; label: string; match: (p: string) => boolean };

const startsWith = (p: string, base: string) => p === base || p.startsWith(base + "/");

/** Route raggiungibili dalla pagina "Altro" (Famiglia & impostazioni). */
const MORE_ROUTES = ["/share", "/calendar", "/reconciliation", "/import"];

const LEFT: NavItem[] = [
    { icon: Home, href: "/", label: "Home", match: p => p === "/" },
    { icon: ListOrdered, href: "/transactions", label: "Movimenti", match: p => startsWith(p, "/transactions") },
];
const RIGHT: NavItem[] = [
    { icon: PieChart, href: "/analytics", label: "Analisi", match: p => startsWith(p, "/analytics") },
    { icon: Menu, href: "/share", label: "Altro", match: p => MORE_ROUTES.some(r => startsWith(p, r)) },
];

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
    const Icon = item.icon;
    const active = item.match(pathname);
    return (
        <Link
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-11 h-16 rounded-2xl transition-colors active:bg-slate-100 ${active ? "text-indigo-600" : "text-slate-500"}`}
        >
            <span className={`flex items-center justify-center w-12 h-8 rounded-full transition-colors ${active ? "bg-indigo-50" : ""}`}>
                <Icon size={22} strokeWidth={active ? 2.5 : 2} />
            </span>
            <span className={`text-xs leading-none ${active ? "font-bold" : "font-semibold"}`}>{item.label}</span>
        </Link>
    );
}

export function BottomNav() {
    const pathname = usePathname() || "/";

    return (
        <nav
            aria-label="Navigazione principale"
            className="md:hidden fixed inset-x-0 bottom-0 z-50 bg-white/95 backdrop-blur-xl border-t border-slate-200/70 shadow-[0_-4px_20px_rgba(15,23,42,0.05)] pb-safe"
        >
            <div className="grid grid-cols-5 items-center h-16 px-1 max-w-lg mx-auto">
                {LEFT.map(item => <NavLink key={item.href} item={item} pathname={pathname} />)}

                <div className="flex justify-center">
                    <button
                        type="button"
                        onClick={openAddTransaction}
                        aria-label="Aggiungi operazione"
                        className="-mt-7 w-[60px] h-[60px] rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-600/30 ring-[5px] ring-[#f1f5f9] active:scale-95 active:bg-indigo-700 transition"
                    >
                        <Plus size={30} strokeWidth={2.75} />
                    </button>
                </div>

                {RIGHT.map(item => <NavLink key={item.href} item={item} pathname={pathname} />)}
            </div>
        </nav>
    );
}
