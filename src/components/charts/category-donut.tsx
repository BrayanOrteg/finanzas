"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { CategorySpending } from "@/lib/queries";
import { formatMoney } from "@/lib/finance/money";

function TooltipCard({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const item = payload[0];
  return (
    <div className="rounded border border-border-strong bg-card px-3 py-2 text-xs shadow-[0_8px_20px_-12px_rgba(0,0,0,0.8)]">
      <p className="font-medium text-foreground">{item.name}</p>
      <p className="tabular mt-0.5 text-muted-foreground">{formatMoney(Number(item.value))}</p>
    </div>
  );
}

export function CategoryDonut({ data }: { data: CategorySpending[] }) {
  const total = data.reduce((sum, item) => sum + item.spent, 0);

  if (!data.length) {
    return (
      <div className="flex h-52 items-center justify-center text-xs text-muted-foreground">
        Sin gastos registrados este mes.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative h-44 w-full saturate-50">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="spent"
              nameKey="name"
              innerRadius={54}
              outerRadius={78}
              paddingAngle={2}
              stroke="none"
            >
              {data.map((item) => (
                <Cell key={item.id} fill={item.color} />
              ))}
            </Pie>
            <Tooltip content={<TooltipCard />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="tv-label text-[9px] text-muted-foreground">Total</span>
          <span className="tabular text-sm font-semibold">
            {formatMoney(total, { compact: true })}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {data.slice(0, 5).map((item) => (
          <div key={item.id} className="flex items-center gap-2 text-[11px]">
            <span className="h-2 w-2 shrink-0 rounded-full saturate-50" style={{ background: item.color }} />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.name}</span>
            <span className="tabular text-foreground">{formatMoney(item.spent, { compact: true })}</span>
            <span className="tabular w-9 text-right text-muted-foreground">
              {item.share.toFixed(0)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
