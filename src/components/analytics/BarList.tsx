import { TrendingUp } from "lucide-react";
import { formatEURCompact } from "@/lib/format";

export interface BarItem {
    key: string;
    label: string;
    value: number;
    /** Valore di confronto (es. media 3 mesi): disegnato come tacca verticale */
    compare?: number;
    /** Testo secondario sotto l'etichetta */
    sub?: string;
}

/**
 * Barre orizzontali con etichetta e importo sempre visibili (niente hover).
 * Se `compare` è presente evidenzia le voci in aumento (> +10% e > 10 €).
 */
export function BarList({ items, color = "bg-indigo-500", compareLabel = "media" }: {
    items: BarItem[];
    color?: string;
    compareLabel?: string;
}) {
    const max = Math.max(1, ...items.map(i => Math.max(i.value, i.compare ?? 0)));
    return (
        <ul className="space-y-3.5">
            {items.map(i => {
                const hasCmp = i.compare !== undefined;
                const delta = hasCmp ? i.value - (i.compare ?? 0) : 0;
                const up = hasCmp && delta > 10 && (i.compare === 0 || delta / (i.compare || 1) > 0.1);
                const pct = hasCmp && i.compare ? Math.round((delta / i.compare) * 100) : null;
                return (
                    <li key={i.key}>
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-sm font-semibold text-slate-700 truncate">{i.label}</span>
                            <span className="text-sm font-extrabold text-slate-900 tabular-nums shrink-0">{formatEURCompact(i.value)}</span>
                        </div>
                        <div className="relative h-2.5 mt-1.5 rounded-full bg-slate-100">
                            <div className={`absolute inset-y-0 left-0 rounded-full ${up ? "bg-rose-500" : color}`}
                                style={{ width: `${(i.value / max) * 100}%` }} />
                            {hasCmp && (i.compare ?? 0) > 0 && (
                                <div className="absolute -top-1 -bottom-1 w-0.5 rounded bg-slate-700"
                                    style={{ left: `calc(${((i.compare ?? 0) / max) * 100}% - 1px)` }} />
                            )}
                        </div>
                        {(hasCmp || i.sub) && (
                            <div className="flex items-center justify-between gap-2 mt-1 text-xs text-slate-500">
                                <span className="truncate">{i.sub ?? (hasCmp ? `${compareLabel} ${formatEURCompact(i.compare)}` : "")}</span>
                                {up && (
                                    <span className="inline-flex items-center gap-1 font-bold text-rose-600 shrink-0">
                                        <TrendingUp size={13} /> {pct !== null ? `+${pct}%` : "nuova"}
                                    </span>
                                )}
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
