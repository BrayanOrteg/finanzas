import Link from "next/link";
import { CalendarClock } from "lucide-react";
import type { CalendarEvent } from "@/lib/finance/calendar";
import { EVENT_KIND } from "@/components/calendar/event-kind";
import { daysUntil, formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";


export function UpcomingList({
  events,
  nextSalaryDate,
  salaryPaused,
  daysToSalary,
}: {
  events: CalendarEvent[];
  nextSalaryDate: string | null;
  salaryPaused: boolean;
  daysToSalary: number | null;
}) {
  const visible = events.filter((event) => event.kind !== "transfer").slice(0, 6);

  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-info" />
            Próximos pagos
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Fechas de nómina, recurrentes y cuotas de deuda
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Link href="/calendario">
            <Button variant="ghost" size="sm">
              Calendario
            </Button>
          </Link>
          <Link href="/movimientos">
            <Button variant="ghost" size="sm">
              Gestionar
            </Button>
          </Link>
        </div>
      </CardHeader>
      <CardContent>
        {visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            No hay pagos programados en los próximos 35 días.
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border/60">
            {visible.map((event) => {
              const style = EVENT_KIND[event.kind];
              const Icon = style.icon;
              const days = daysUntil(event.date);
              return (
                <div key={event.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span
                    className={cn(
                      "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
                      style.chip,
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{event.label}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {event.reserved ? "Ya apartado" : formatDate(event.date, "d MMM")}
                      {event.reserved
                        ? ""
                        : days === 0
                        ? " · hoy"
                        : days === 1
                          ? " · mañana"
                          : days > 1
                            ? ` · en ${days} días`
                            : ""}
                      {event.meta ? ` · ${event.meta}` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-xs font-semibold",
                      event.informational
                        ? "text-muted-foreground"
                        : event.amount < 0
                          ? "text-negative"
                          : "text-positive",
                    )}
                  >
                    {event.informational
                      ? "—"
                      : formatMoney(event.amount, { signed: true })}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/40 px-3 py-2 text-[11px]">
          <span className="text-muted-foreground">
            Próximo salario:{" "}
            <span className="font-medium text-foreground">
              {nextSalaryDate
                ? formatDate(nextSalaryDate)
                : salaryPaused
                  ? "en pausa"
                  : "sin configurar"}
            </span>
          </span>
          {daysToSalary !== null ? (
            <Badge tone={daysToSalary <= 3 ? "warning" : "muted"}>
              {daysToSalary === 0
                ? "hoy"
                : daysToSalary === 1
                  ? "en 1 día"
                  : `en ${daysToSalary} días`}
            </Badge>
          ) : (
            <Link href={salaryPaused ? "/movimientos" : "/ajustes"} className="text-primary">
              {salaryPaused ? "Reactivar →" : "Configurar →"}
            </Link>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
