import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
    return (
        <div className="flex flex-col items-center text-center py-10 px-6">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                <Icon size={26} />
            </div>
            <p className="font-bold text-slate-800">{title}</p>
            {text && <p className="text-sm text-slate-500 mt-1 max-w-xs">{text}</p>}
            {action && <div className="mt-4">{action}</div>}
        </div>
    );
}

export function Skeleton({ className = "" }: { className?: string }) {
    return <div className={`animate-pulse rounded-2xl bg-slate-200/60 ${className}`} />;
}
