"use client";

import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { formatEUR, formatEURCompact } from "@/lib/format";

export interface TrendPoint {
    label: string;
    expense: number;
    income: number;
}

export const TREND_COLORS = { expense: "#6366f1", income: "#059669" };

/** Andamento mensile spese famiglia vs entrate conto comune. Altezza fissa, leggibile a 360px. */
export default function TrendChart({ data }: { data: TrendPoint[] }) {
    return (
        <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} interval={0}
                        tick={{ fill: "#64748b", fontSize: 12, fontWeight: 600 }} />
                    <YAxis axisLine={false} tickLine={false} width={56} tickCount={4}
                        tickFormatter={v => formatEURCompact(v)}
                        tick={{ fill: "#94a3b8", fontSize: 12 }} />
                    <Tooltip
                        cursor={{ fill: "#f1f5f9" }}
                        formatter={(v, name) => [formatEUR(Number(v)), name === "expense" ? "Spese famiglia" : "Entrate comuni"]}
                        contentStyle={{ borderRadius: 14, border: "1px solid #e2e8f0", fontSize: 13, fontWeight: 600 }}
                    />
                    <Bar dataKey="expense" name="expense" fill={TREND_COLORS.expense} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="income" name="income" fill={TREND_COLORS.income} radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}
