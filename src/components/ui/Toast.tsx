"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CheckCircle2, AlertCircle, Info } from "lucide-react";

type ToastKind = "success" | "error" | "info";
interface ToastItem { id: number; kind: ToastKind; message: string }

const ToastCtx = createContext<(message: string, kind?: ToastKind) => void>(() => {});

/** Sostituisce alert(): toast("Salvato", "success") */
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
    const [items, setItems] = useState<ToastItem[]>([]);
    const push = useCallback((message: string, kind: ToastKind = "success") => {
        const id = Date.now() + Math.random();
        setItems(prev => [...prev, { id, kind, message }]);
        setTimeout(() => setItems(prev => prev.filter(t => t.id !== id)), kind === "error" ? 5000 : 2800);
    }, []);

    return (
        <ToastCtx.Provider value={push}>
            {children}
            <div className="fixed inset-x-0 z-[200] flex flex-col items-center gap-2 px-4 pointer-events-none toast-offset">
                {items.map(t => {
                    const Icon = t.kind === "success" ? CheckCircle2 : t.kind === "error" ? AlertCircle : Info;
                    const tone = t.kind === "success" ? "bg-slate-900 text-white" : t.kind === "error" ? "bg-rose-600 text-white" : "bg-white text-slate-800 border border-slate-200";
                    return (
                        <div key={t.id} role="status" className={`pointer-events-auto flex items-center gap-2.5 max-w-md w-full md:w-auto px-4 py-3 rounded-2xl shadow-xl text-sm font-semibold animate-sheet ${tone}`}>
                            <Icon size={18} className="shrink-0" />
                            <span>{t.message}</span>
                        </div>
                    );
                })}
            </div>
        </ToastCtx.Provider>
    );
}
