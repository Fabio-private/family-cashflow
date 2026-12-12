"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Wallet } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { Sidebar } from "./Sidebar";
import { BottomNav } from "./BottomNav";
import { GlobalAddTransaction } from "./GlobalAddTransaction";

interface AppLayoutProps {
    children: React.ReactNode;
}

const PUBLIC_PAGES = ["/select-profile"];

function SplashLoader() {
    return (
        <div className="min-h-dvh w-full flex flex-col items-center justify-center gap-5 bg-[#f1f5f9] pt-safe pb-safe">
            <div className="relative">
                <span className="absolute inset-0 rounded-3xl bg-indigo-400/30 animate-ping" />
                <span className="relative w-16 h-16 rounded-3xl bg-indigo-600 text-white flex items-center justify-center shadow-xl shadow-indigo-600/25">
                    <Wallet size={30} strokeWidth={2.5} />
                </span>
            </div>
            <div className="text-center">
                <p className="text-lg font-extrabold text-slate-900">Cashflow di Famiglia</p>
                <p className="text-sm text-slate-500 mt-0.5">Caricamento…</p>
            </div>
        </div>
    );
}

export function AppLayout({ children }: AppLayoutProps) {
    const { member, loading } = useAuth();
    const pathname = usePathname();
    const router = useRouter();
    const isPublicPage = PUBLIC_PAGES.includes(pathname);

    useEffect(() => {
        if (!loading && !member && !isPublicPage) {
            router.replace("/select-profile");
        }
    }, [member, loading, isPublicPage, router]);

    if (loading) return <SplashLoader />;

    if (isPublicPage) return <>{children}</>;

    // In attesa del redirect a /select-profile
    if (!member) return <SplashLoader />;

    return (
        <div className="min-h-dvh w-full bg-[#f1f5f9]">
            {/* Sidebar (solo desktop) */}
            <Sidebar />

            {/* Contenuto: su mobile scrolla il body (niente h-screen/overflow-hidden, che rompono iOS) */}
            <main className="md:ml-24 px-4 md:px-10 pt-[calc(env(safe-area-inset-top)+1rem)] md:pt-10 pb-[calc(env(safe-area-inset-bottom)+6.5rem)] md:pb-10">
                <div className="max-w-[1600px] mx-auto">{children}</div>
            </main>

            {/* Bottom nav (solo mobile) */}
            <BottomNav />

            {/* Form "Nuova operazione" globale (aperto dal "+") */}
            <GlobalAddTransaction />
        </div>
    );
}
