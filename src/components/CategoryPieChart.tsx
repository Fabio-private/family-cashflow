"use client";

import { PieChart, Pie, Cell } from "recharts";

interface CategoryPieChartProps {
    data: {
        name: string;
        value: number;
        color?: string;
    }[];
    /** Lato del donut in px (default 128) */
    size?: number;
}

const COLORS = ["#6366f1", "#10b981", "#f59e0b", "#f43f5e", "#8b5cf6", "#06b6d4", "#ec4899"];

/**
 * Donut compatto e statico (niente tooltip/legenda: su mobile il dettaglio è
 * nelle barre sotto). Dimensione fissa: evita ResponsiveContainer e i suoi
 * warning di misura 0 durante il caricamento.
 */
export default function CategoryPieChart({ data, size = 128 }: CategoryPieChartProps) {
    const thickness = Math.max(12, Math.round(size * 0.14));
    return (
        <PieChart width={size} height={size} aria-hidden>
            <Pie
                data={data}
                cx="50%"
                cy="50%"
                innerRadius={size / 2 - thickness}
                outerRadius={size / 2}
                paddingAngle={data.length > 1 ? 2 : 0}
                dataKey="value"
                stroke="none"
                isAnimationActive={false}
            >
                {data.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color || COLORS[index % COLORS.length]} />
                ))}
            </Pie>
        </PieChart>
    );
}
