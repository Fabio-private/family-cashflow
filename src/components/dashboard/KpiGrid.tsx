import { ArrowDownRight, ArrowUpRight, Minus, PiggyBank, ShoppingBag, UtensilsCrossed, Wallet, type LucideIcon } from "lucide-react";
import { formatEURCompact } from "@/lib/format";

interface Kpi {
    label: string;
    value: number;
    icon: LucideIcon;
    tone: string;
    /** Variazione % vs mese prima (null = non calcolabile) */
    trend?: number | null;
    /** true se un aumento è negativo (es. spese) */
    increaseIsBad?: boolean;
    note?: string;
    valueClass?: string;
}

function Trend({ pct, increaseIsBad }: { pct: number | null | undefined; increaseIsBad?: boolean }) {
    if (pct === undefined) return null;
    if (pct === null || !isFinite(pct)) return <p className="text-[13px] text-slate-400 mt-1">— vs mese prima</p>;
    const rounded = Math.round(pct);
    if (rounded === 0) {
        return (
            <p className="flex items-center gap-1 text-[13px] font-semibold text-slate-500 mt-1">
                <Minus size={14} /> stabile vs mese prima
            </p>
        );
    }
    const up = rounded > 0;
    const bad = increaseIsBad ? up : !up;
    const Icon = up ? ArrowUpRight : ArrowDownRight;
    return (
        <p className={`flex items-center gap-0.5 text-[13px] font-semibold mt-1 ${bad ? "text-rose-600" : "text-emerald-600"}`}>
            <Icon size={15} /> {up ? "+" : ""}{rounded}% <span className="font-normal text-slate-400 ml-1">vs mese prima</span>
        </p>
    );
}

function KpiTile({ k }: { k: Kpi }) {
    const Icon = k.icon;
    return (
        <div className="card p-3.5 md:p-4 min-w-0">
            <div className="flex items-center gap-2">
                <span className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center ${k.tone}`}>
                    <Icon size={17} />
                </span>
                <p className="text-[13px] font-semibold text-slate-500 leading-tight">{k.label}</p>
            </div>
            <p className={`text-2xl font-extrabold tracking-tight mt-2 truncate ${k.valueClass ?? "text-slate-900"}`}>{formatEURCompact(k.value)}</p>
            {k.note ? <p className="text-[13px] text-slate-400 mt-1">{k.note}</p> : <Trend pct={k.trend} increaseIsBad={k.increaseIsBad} />}
        </div>
    );
}

export function KpiGrid(props: {
    familySpend: number;
    familySpendTrend: number | null;
    jointIncome: number;
    jointIncomeTrend: number | null;
    jointNet: number;
    mealVoucherBalance: number;
}) {
    const kpis: Kpi[] = [
        { label: "Spese famiglia", value: props.familySpend, icon: ShoppingBag, tone: "bg-rose-50 text-rose-500", trend: props.familySpendTrend, increaseIsBad: true },
        { label: "Entrate conto comune", value: props.jointIncome, icon: Wallet, tone: "bg-emerald-50 text-emerald-600", trend: props.jointIncomeTrend },
        {
            label: "Saldo conto comune",
            value: props.jointNet,
            icon: PiggyBank,
            tone: "bg-indigo-50 text-indigo-600",
            note: props.jointNet >= 0 ? "Entrate − uscite del mese" : "Uscite oltre le entrate",
            valueClass: props.jointNet < 0 ? "text-rose-600" : "text-slate-900",
        },
        { label: "Buoni pasto disponibili", value: props.mealVoucherBalance, icon: UtensilsCrossed, tone: "bg-amber-50 text-amber-600", note: "Saldo ad oggi" },
    ];
    return (
        <section aria-label="Numeri del mese" className="grid grid-cols-2 gap-3">
            {kpis.map(k => <KpiTile key={k.label} k={k} />)}
        </section>
    );
}
