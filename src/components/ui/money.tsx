import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/finance/money";

export function Money({
  cents,
  className,
  tone = "auto",
  compact = false,
  signed = false,
  decimals = false,
  currency = true,
}: {
  cents: number;
  className?: string;
  tone?: "auto" | "positive" | "negative" | "muted" | "none";
  compact?: boolean;
  signed?: boolean;
  decimals?: boolean;
  currency?: boolean;
}) {
  const toneClass =
    tone === "auto"
      ? cents > 0
        ? "text-positive"
        : cents < 0
          ? "text-negative"
          : "text-foreground"
      : tone === "positive"
        ? "text-positive"
        : tone === "negative"
          ? "text-negative"
          : tone === "muted"
            ? "text-muted-foreground"
            : "";

  return (
    <span className={cn("tabular", toneClass, className)}>
      {formatMoney(cents, { compact, signed, decimals, currency })}
    </span>
  );
}
