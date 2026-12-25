"use client";

import { useId } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ProjectionRow } from "@/lib/finance/projection";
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

export function ProjectionChart({
  data,
  height = 220,
}: {
  data: ProjectionRow[];
  height?: number;
}) {
  const gradientId = `liquid-${useId().replace(/:/g, "")}`;
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3e7d70" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#3e7d70" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(168,170,150,0.14)" vertical={false} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#8f8a7a", fontSize: 10 }}
            dy={6}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#8f8a7a", fontSize: 10 }}
            tickFormatter={(value) => formatMoney(Number(value), { compact: true })}
            width={58}
          />
          <Tooltip content={<TooltipCard />} />
          <Area
            type="monotone"
            dataKey="liquid"
            name="Saldo líquido"
            stroke="#3e7d70"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
          />
          <Area
            type="monotone"
            dataKey="debtBalance"
            name="Deuda"
            stroke="#c1272d"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            fill="transparent"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
