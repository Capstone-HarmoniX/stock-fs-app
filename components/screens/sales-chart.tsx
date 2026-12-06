"use client";

import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatRupiah, formatRupiahShort } from "@/lib/format";

export interface WeekPoint {
  label: string; // "10 Nov"
  total: number;
  current: boolean;
}

export function SalesChart({ data }: { data: WeekPoint[] }) {
  return (
    <div className="h-48 w-full" role="img" aria-label={`Penjualan per minggu: ${data.map((d) => `${d.label} ${formatRupiah(d.total)}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height: 192 }}>
        <BarChart data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--color-text-primary)", fontSize: 11 }} interval={0} />
          <YAxis hide domain={[0, "auto"]} />
          <Tooltip
            cursor={{ fill: "var(--color-chart-cursor)" }}
            formatter={(v) => [formatRupiah(Number(v)), "Penjualan"]}
            labelFormatter={(l) => `Minggu ${l}`}
            contentStyle={{
              background: "var(--color-background-primary-default)",
              border: "1px solid var(--color-border-button-default)",
              borderRadius: 12,
              color: "var(--color-text-primary)",
              fontSize: 13,
            }}
            labelStyle={{ color: "var(--color-text-primary)" }}
            itemStyle={{ color: "var(--color-text-primary)" }}
          />
          <Bar dataKey="total" radius={[6, 6, 6, 6]} maxBarSize={36} label={false}>
            {data.map((d) => (
              <Cell key={d.label} fill={d.current ? "var(--color-chart-2-active)" : "var(--color-foreground-icon-tertiary)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <span className="sr-only">{formatRupiahShort(data.at(-1)?.total ?? 0)}</span>
    </div>
  );
}
