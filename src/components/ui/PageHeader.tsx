import type { ReactNode } from "react";

/** Header di pagina compatto, coerente su tutte le schermate. */
export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
    return (
        <div className="flex items-end justify-between gap-3 mb-4 md:mb-6">
            <div className="min-w-0">
                <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight truncate">{title}</h1>
                {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
            </div>
            {action && <div className="shrink-0">{action}</div>}
        </div>
    );
}
