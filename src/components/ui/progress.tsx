import { cn } from "@/lib/utils";

export function Progress({
  value,
  className,
  barClassName,
  tone = "primary",
}: {
  value: number;
  className?: string;
  barClassName?: string;
  tone?: "primary" | "warning" | "negative" | "info";
}) {
  const safe = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const tones = {
    primary: "bg-primary",
    warning: "bg-warning",
    negative: "bg-negative",
    info: "bg-info",
  };
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[#1f211a]", className)}>
      <div
        className={cn("h-full rounded-full transition-all duration-500", tones[tone], barClassName)}
        style={{ width: `${safe}%` }}
      />
    </div>
  );
}
