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
import type { PayoffTimelineRow } from "@/lib/finance/payoff";
import { formatMoney } from "@/lib/finance/money";

export function PayoffChart({ data }: { data: PayoffTimelineRow[] }) {
  const gradientId = `payoff-${useId().replace(/:/g, "")}`;
  const chartData = data.map((row) => ({ ...row, label: `M${row.month}` }));

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 8, right: 6, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#c1272d" stopOpacity={0.3} />
              <stop offset="100%" stopColor="#c1272d" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(168,170,150,0.14)" vertical={false} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#8f8a7a", fontSize: 10 }}
            dy={6}
            interval="preserveStartEnd"
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#8f8a7a", fontSize: 10 }}
            tickFormatter={(value) => formatMoney(Number(value), { compact: true })}
            width={58}
          />
          <Tooltip
            content={({ active, payload }: any) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload;
              return (
                <div className="rounded border border-border-strong bg-card px-3 py-2 text-xs shadow-[0_8px_20px_-12px_rgba(0,0,0,0.8)]">
                  <p className="mb-1 font-medium">Mes {row.month}</p>
                  <p className="tabular text-muted-foreground">
                    Saldo: {formatMoney(row.balance)}
                  </p>
                  <p className="tabular text-muted-foreground">
                    Intereses: {formatMoney(row.interest)}
                  </p>
                </div>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="balance"
            name="Saldo"
            stroke="#c1272d"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
