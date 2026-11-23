import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  delta,
  deltaLabel,
  goodWhen = "up",
  accent = "neutral",
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  delta?: number | null;
  deltaLabel?: string;
  goodWhen?: "up" | "down";
  accent?: "positive" | "negative" | "info" | "warning" | "neutral";
  className?: string;
}) {
  const accents = {
    positive: "text-primary bg-primary/10 border-primary/20",
    negative: "text-negative bg-negative/10 border-negative/20",
    info: "text-info bg-info/10 border-info/20",
    warning: "text-warning bg-warning/10 border-warning/20",
    neutral: "text-muted-foreground bg-muted border-border",
  };

  const deltaPositive = (delta ?? 0) >= 0;
  const isGood = goodWhen === "down" ? !deltaPositive : deltaPositive;

  return (
    <Card className={cn("relative overflow-hidden p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="tv-label text-[10px] font-medium text-muted-foreground">
            {label}
          </p>
          <div className="tv-display mt-1.5 text-2xl font-semibold tracking-tight">{value}</div>
        </div>
        <span
          className={cn(
            "grid h-9 w-9 shrink-0 place-items-center rounded border",
            accents[accent],
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-3 flex min-h-4 items-center gap-2 text-[11px] text-muted-foreground">
        {delta !== undefined && delta !== null && Number.isFinite(delta) ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium",
              isGood ? "bg-positive/10 text-positive" : "bg-negative/10 text-negative",
            )}
          >
            {deltaPositive ? (
              <ArrowUpRight className="h-3 w-3" />
            ) : (
              <ArrowDownRight className="h-3 w-3" />
            )}
            {Math.abs(delta).toFixed(1)}%
          </span>
        ) : null}
        {deltaLabel ? <span className="truncate">{deltaLabel}</span> : null}
        {hint}
      </div>
    </Card>
  );
}
