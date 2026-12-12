"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

// Pila dei pannelli aperti: Esc e il blocco scroll riguardano solo quello in cima.
const openStack: symbol[] = [];

interface SheetProps {
    open: boolean;
    onClose: () => void;
    title?: ReactNode;
    subtitle?: ReactNode;
    children: ReactNode;
    /** Barra azioni fissa in fondo (es. pulsante Salva) */
    footer?: ReactNode;
    /** Su desktop: larghezza massima */
    size?: "sm" | "md" | "lg";
}

/**
 * Bottom sheet su mobile, dialog centrato da md in su.
 * Blocca lo scroll del body, chiude con Esc / tap sullo sfondo, rispetta la safe-area.
 */
export function Sheet({ open, onClose, title, subtitle, children, footer, size = "md" }: SheetProps) {
    useEffect(() => {
        if (!open) return;
        const id = Symbol("sheet");
        openStack.push(id);
        document.body.style.overflow = "hidden";
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" && openStack[openStack.length - 1] === id) onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => {
            const i = openStack.indexOf(id);
            if (i >= 0) openStack.splice(i, 1);
            if (openStack.length === 0) document.body.style.overflow = "";
            window.removeEventListener("keydown", onKey);
        };
    }, [open, onClose]);

    if (!open || typeof document === "undefined") return null;
    const maxW = size === "sm" ? "md:max-w-sm" : size === "lg" ? "md:max-w-2xl" : "md:max-w-lg";

    return createPortal(
        <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center" role="dialog" aria-modal="true">
            <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm animate-fade" onClick={onClose} />
            <div className={`relative w-full ${maxW} max-h-[92dvh] flex flex-col bg-white rounded-t-3xl md:rounded-3xl shadow-2xl animate-sheet`}>
                <div className="md:hidden flex justify-center pt-2.5 pb-1">
                    <span className="w-10 h-1.5 rounded-full bg-slate-200" />
                </div>
                {(title || subtitle) && (
                    <div className="flex items-start justify-between gap-3 px-5 pt-2 md:pt-5 pb-3">
                        <div className="min-w-0">
                            {title && <h2 className="text-lg font-extrabold text-slate-900 leading-tight">{title}</h2>}
                            {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
                        </div>
                        <button onClick={onClose} aria-label="Chiudi" className="tap-target -mr-2 -mt-1 rounded-full text-slate-400 hover:bg-slate-100 active:bg-slate-100">
                            <X size={22} />
                        </button>
                    </div>
                )}
                <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
                {footer && (
                    <div className="border-t border-slate-100 px-5 pt-3 pb-safe-3 bg-white rounded-b-none md:rounded-b-3xl">{footer}</div>
                )}
                {!footer && <div className="pb-safe" />}
            </div>
        </div>,
        document.body
    );
}

interface ConfirmProps {
    open: boolean;
    title: string;
    message?: ReactNode;
    confirmLabel?: string;
    danger?: boolean;
    loading?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export function ConfirmSheet({ open, title, message, confirmLabel = "Conferma", danger, loading, onConfirm, onCancel }: ConfirmProps) {
    return (
        <Sheet open={open} onClose={onCancel} title={title} size="sm"
            footer={
                <div className="flex gap-3">
                    <button onClick={onCancel} className="btn-secondary flex-1">Annulla</button>
                    <button onClick={onConfirm} disabled={loading}
                        className={`flex-1 ${danger ? "btn-danger" : "btn-primary"}`}>
                        {loading ? "Attendere…" : confirmLabel}
                    </button>
                </div>
            }>
            {message && <div className="text-sm text-slate-600">{message}</div>}
        </Sheet>
    );
}
