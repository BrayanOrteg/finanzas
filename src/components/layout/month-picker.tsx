"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonthsToKey, monthLabel, nowMonthKey } from "@/lib/finance/dates";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function MonthPicker({
  month,
  className,
  compact = false,
}: {
  month: string;
  className?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function go(nextMonth: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("mes", nextMonth);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-xl border border-border bg-card/70 p-1",
        className,
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label="Mes anterior"
        onClick={() => go(addMonthsToKey(month, -1))}
        className="h-7 w-7"
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <div className="relative">
        <span
          className={cn(
            "block min-w-32 text-center text-xs font-medium capitalize",
            compact ? "px-1" : "px-2",
          )}
        >
          {monthLabel(month)}
        </span>
        <input
          type="month"
          value={month}
          onChange={(event) => event.target.value && go(event.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Elegir mes"
        />
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Mes siguiente"
        onClick={() => go(addMonthsToKey(month, 1))}
        className="h-7 w-7"
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
      {month !== nowMonthKey() ? (
        <Button
          variant="ghost"
          size="sm"
          className="ml-1 h-7 px-2 text-[10px]"
          onClick={() => go(nowMonthKey())}
        >
          Hoy
        </Button>
      ) : null}
    </div>
  );
}
