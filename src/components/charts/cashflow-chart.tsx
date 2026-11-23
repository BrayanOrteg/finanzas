"use client";

import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CashflowPoint } from "@/lib/queries";
import { formatMoney } from "@/lib/finance/money";

function TooltipCard({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded border border-border-strong bg-card px-3 py-2 text-xs shadow-[0_8px_20px_-12px_rgba(0,0,0,0.8)]">
      <p className="mb-1 font-medium capitalize text-foreground">{label}</p>
      {payload.map((entry: any) => (
        <div key={entry.dataKey} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: entry.color }} />
            {entry.name}
          </span>
          <span className="tabular text-foreground">{formatMoney(Number(entry.value))}</span>
        </div>
      ))}
    </div>
  );
}

export function CashflowChart({ data }: { data: CashflowPoint[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="rgba(168,170,150,0.14)" vertical={false} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#8f8a7a", fontSize: 11 }}
            dy={6}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#8f8a7a", fontSize: 10 }}
            tickFormatter={(value) => formatMoney(Number(value), { compact: true })}
            width={58}
          />
          <Tooltip content={<TooltipCard />} cursor={{ fill: "rgba(168,170,150,0.07)" }} />
          <Bar dataKey="income" name="Ingresos" fill="#7a9b43" radius={[4, 4, 0, 0]} barSize={14} />
          <Bar dataKey="expenses" name="Gastos" fill="#a51e24" radius={[4, 4, 0, 0]} barSize={14} />
          <Line
            type="monotone"
            dataKey="savings"
            name="Ahorro"
            stroke="#3e7d70"
            strokeWidth={2}
            dot={{ r: 2.5, fill: "#3e7d70", strokeWidth: 0 }}
            activeDot={{ r: 4 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
