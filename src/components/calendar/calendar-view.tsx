"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, CalendarDays, Receipt } from "lucide-react";
import type { PlanningContext } from "@/lib/queries";
import type { Account, Category, FamilyMember } from "@/lib/types";
import type {
  CalendarEvent,
  CalendarEventKind,
  CalendarTimeline,
} from "@/lib/finance/calendar";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EVENT_KIND } from "@/components/calendar/event-kind";
import { CalendarDayDialog } from "@/components/calendar/calendar-day-dialog";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function money(event: CalendarEvent): string {
  if (event.informational || event.amount === 0) return "";
  return formatMoney(event.amount, { signed: true });
}

function monthCells(monthStart: string) {
  const [year, month] = monthStart.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const cells: Array<number | null> = [];
  for (let index = 0; index < firstWeekday; index += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function EventChip({ event, compact = false }: { event: CalendarEvent; compact?: boolean }) {
  const style = EVENT_KIND[event.kind];
  const Icon = style.icon;
  return (
    <div
      className={cn(
        "flex items-center gap-1 overflow-hidden rounded px-1 py-0.5",
        style.chip,
        compact ? "text-[9px]" : "text-[10px]",
      )}
      title={`${event.label}${event.meta ? ` · ${event.meta}` : ""}`}
    >
      <Icon className={cn("shrink-0", compact ? "h-2.5 w-2.5" : "h-3 w-3")} />
      <span className="truncate">{event.label}</span>
      {!event.informational && event.amount !== 0 ? (
        <span className="ml-auto shrink-0 font-medium">{money(event)}</span>
      ) : null}
    </div>
  );
}

export function CalendarView({
  monthName,
  monthStart,
  events,
  timeline,
  planning,
  accounts,
  categories,
  familyMembers,
}: {
  monthName: string;
  monthStart: string;
  events: CalendarEvent[];
  timeline: CalendarTimeline;
  planning: PlanningContext;
  accounts: Account[];
  categories: Category[];
  familyMembers: FamilyMember[];
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const cells = monthCells(monthStart);
  const byDate = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const list = byDate.get(event.date) ?? [];
    list.push(event);
    byDate.set(event.date, list);
  }

  const [year, month] = monthStart.split("-").map(Number);
  const todayISO = planning.today;
  const balanceByDate = new Map(timeline.days.map((day) => [day.date, day.balance]));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card/90 p-4">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Próximo pago</p>
          <p className="mt-1 text-lg font-semibold">
            {planning.nextSalaryDate
              ? formatDate(planning.nextSalaryDate)
              : planning.salaryPaused
                ? "En pausa"
                : "Sin configurar"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {planning.nextSalaryDate
              ? planning.daysToSalary === 0
                ? "Es hoy"
                : `En ${planning.daysToSalary} día${planning.daysToSalary === 1 ? "" : "s"}`
              : planning.salaryPaused
                ? "Reactiva tu sueldo en Movimientos → Recurrentes"
                : "Configura el ingreso y el día en Ajustes → Perfil"}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card/90 p-4">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Disponible hasta el pago
          </p>
          <p
            className={cn(
              "mt-1 text-lg font-semibold",
              timeline.availableUntilSalary < 0 ? "text-negative" : "text-foreground",
            )}
          >
            {formatMoney(timeline.availableUntilSalary)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Saldo mínimo antes de que llegue la nómina
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card/90 p-4">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Obligaciones antes del pago
          </p>
          <p className="mt-1 text-lg font-semibold">{formatMoney(timeline.pendingUntilSalary)}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Recurrentes y cuotas de deuda
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card/90 p-4">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Día más crítico
          </p>
          <p
            className={cn(
              "mt-1 text-lg font-semibold",
              timeline.minBalance < 0 ? "text-negative" : "text-foreground",
            )}
          >
            {formatMoney(timeline.minBalance)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {timeline.minBalanceDate ? formatDate(timeline.minBalanceDate) : "Sin movimientos próximos"}
          </p>
        </div>
      </div>

      {!planning.salaryDay ? (
        <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-warning/30 bg-warning/5 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div>
              <p className="text-sm font-medium">Falta la fecha de tu salario</p>
              <p className="text-xs text-muted-foreground">
                Sin ella no podemos ubicar el ingreso en el calendario ni calcular cuánto te queda
                antes del próximo pago.
              </p>
            </div>
          </div>
          <Link href="/ajustes">
            <Button size="sm" variant="outline">
              Configurar
            </Button>
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 capitalize">
                <CalendarDays className="h-4 w-4 text-primary" />
                {monthName}
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Nómina, recurrentes, cuotas de deuda y compras planeadas.
              </p>
            </div>
            <Badge tone="muted">{events.length} eventos</Badge>
          </CardHeader>
          <CardContent>
            <div className="hidden grid-cols-7 gap-1 sm:grid">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="pb-1 text-center text-[10px] font-medium uppercase tracking-wide text-muted-foreground"
                >
                  {day}
                </div>
              ))}
              {cells.map((day, index) => {
                if (day === null) {
                  return <div key={`empty-${index}`} className="min-h-20 rounded-lg bg-muted/10" />;
                }
                const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const dayEvents = byDate.get(date) ?? [];
                const isToday = date === todayISO;
                return (
                  <div
                    key={date}
                    role="button"
                    tabIndex={0}
                    aria-label={`Ver eventos del ${date}`}
                    onClick={() => setSelectedDate(date)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedDate(date);
                      }
                    }}
                    className={cn(
                      "min-h-20 cursor-pointer rounded-lg border p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isToday
                        ? "border-primary/50 bg-primary/5"
                        : "border-border/60 bg-background/40",
                      "hover:border-primary/50 hover:bg-primary/5",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "text-[11px] font-medium",
                          isToday ? "text-primary" : "text-muted-foreground",
                        )}
                      >
                        {day}
                      </span>
                      {dayEvents.some((event) => !event.informational && event.amount < 0) ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-negative/70" />
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-col gap-0.5">
                      {dayEvents.slice(0, 2).map((event) => (
                        <EventChip key={event.id} event={event} compact />
                      ))}
                      {dayEvents.length > 2 ? (
                        <span className="pl-1 text-[9px] text-muted-foreground">
                          +{dayEvents.length - 2} más
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Agenda del mes en móvil: la rejilla de 7 columnas no es legible */}
            <div className="flex flex-col sm:hidden">
              {cells
                .filter((day): day is number => day !== null)
                .map((day) => {
                  const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                  const dayEvents = byDate.get(date) ?? [];
                  if (dayEvents.length === 0) return null;
                  const isToday = date === todayISO;
                  const outflow = dayEvents
                    .filter((event) => !event.informational && event.amount < 0)
                    .reduce((sum, event) => sum + Math.abs(event.amount), 0);
                  return (
                    <button
                      key={date}
                      type="button"
                      onClick={() => setSelectedDate(date)}
                      className={cn(
                        "flex items-start gap-3 border-b border-border/60 px-1 py-2.5 text-left transition-colors last:border-b-0",
                        isToday ? "bg-primary/5" : "hover:bg-muted/40",
                      )}
                    >
                      <span className="w-14 shrink-0">
                        <span
                          className={cn(
                            "block text-sm font-semibold",
                            isToday ? "text-primary" : "text-foreground",
                          )}
                        >
                          {day}
                        </span>
                        <span className="tv-label block text-[8px] text-muted-foreground">
                          {formatDate(date, "EEE")}
                        </span>
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        {dayEvents.slice(0, 3).map((event) => (
                          <EventChip key={event.id} event={event} />
                        ))}
                        {dayEvents.length > 3 ? (
                          <span className="text-[10px] text-muted-foreground">
                            +{dayEvents.length - 3} más
                          </span>
                        ) : null}
                      </span>
                      {outflow > 0 ? (
                        <span className="tabular shrink-0 text-[11px] font-medium text-negative">
                          −{formatMoney(outflow)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              {events.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Este mes no tiene eventos programados.
                </p>
              ) : null}
            </div>

            <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-muted-foreground">
              {(
                ["salary", "expense", "debt", "wishlist", "family"] as CalendarEventKind[]
              ).map((kind) => {
                const style = EVENT_KIND[kind];
                return (
                  <span key={kind} className="inline-flex items-center gap-1.5">
                    <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
                    {style.label}
                  </span>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-info" />
              Flujo de caja
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Próximos días con saldo proyectado. Los planes son solo recordatorios.
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-center justify-between rounded-xl border border-border bg-background/40 p-3">
              <span className="text-[11px] text-muted-foreground">Saldo hoy</span>
              <span className="text-sm font-semibold">{formatMoney(timeline.startBalance)}</span>
            </div>

            {timeline.days.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No hay eventos en los próximos días.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {timeline.days.map((day) => (
                  <div
                    key={day.date}
                    className={cn(
                      "rounded-xl border p-2.5",
                      day.balance < 0
                        ? "border-negative/30 bg-negative/5"
                        : "border-border/60 bg-background/40",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-medium capitalize">
                        {formatDate(day.date, "EEE d MMM")}
                      </p>
                      <p
                        className={cn(
                          "text-[11px] font-semibold",
                          day.balance < 0 ? "text-negative" : "text-foreground",
                        )}
                      >
                        {formatMoney(day.balance)}
                      </p>
                    </div>
                    <div className="mt-1 flex flex-col gap-0.5">
                      {day.events.map((event) => (
                        <div
                          key={event.id}
                          className="flex items-center justify-between gap-2 text-[10px]"
                        >
                          <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
                            {(() => {
                              const Icon = EVENT_KIND[event.kind].icon;
                              return <Icon className="h-3 w-3 shrink-0" />;
                            })()}
                            <span className="truncate">{event.label}</span>
                          </span>
                          <span
                            className={cn(
                              "shrink-0 font-medium",
                              event.informational
                                ? "text-muted-foreground"
                                : event.amount < 0
                                  ? "text-negative"
                                  : "text-positive",
                            )}
                          >
                            {event.informational ? "—" : money(event)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl border border-border bg-background/40 p-3">
              <span className="text-[11px] text-muted-foreground">Saldo al final del periodo</span>
              <span
                className={cn(
                  "text-sm font-semibold",
                  timeline.endBalance < 0 ? "text-negative" : "text-foreground",
                )}
              >
                {formatMoney(timeline.endBalance)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <CalendarDayDialog
        date={selectedDate}
        events={selectedDate ? (byDate.get(selectedDate) ?? []) : []}
        balance={selectedDate ? (balanceByDate.get(selectedDate) ?? null) : null}
        accounts={accounts}
        categories={categories}
        familyMembers={familyMembers}
        open={selectedDate !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedDate(null);
        }}
      />
    </div>
  );
}
