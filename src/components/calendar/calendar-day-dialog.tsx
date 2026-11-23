"use client";

import { Plus } from "lucide-react";
import type { Account, Category, FamilyMember } from "@/lib/types";
import type { CalendarEvent } from "@/lib/finance/calendar";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TransactionDialog } from "@/components/transactions/transaction-dialog";
import { EVENT_KIND } from "@/components/calendar/event-kind";

export function CalendarDayDialog({
  date,
  events,
  balance,
  accounts,
  categories,
  familyMembers,
  open,
  onOpenChange,
}: {
  date: string | null;
  events: CalendarEvent[];
  balance: number | null;
  accounts: Account[];
  categories: Category[];
  familyMembers: FamilyMember[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!date) return null;

  const obligations = events
    .filter((event) => !event.informational && event.amount < 0)
    .reduce((sum, event) => sum + Math.abs(event.amount), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="capitalize">
            {formatDate(date, "EEEE d 'de' MMMM 'de' yyyy")}
          </DialogTitle>
          <DialogDescription>
            {events.length === 0
              ? "No hay eventos programados este día."
              : `${events.length} evento${events.length === 1 ? "" : "s"}`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {balance !== null ? (
            <div className="flex items-center justify-between rounded border border-border bg-[#0e0f0c] p-3">
              <span className="text-[11px] text-muted-foreground">
                Saldo proyectado al final del día
              </span>
              <span
                className={cn(
                  "tabular text-sm font-semibold",
                  balance < 0 ? "text-negative" : "",
                )}
              >
                {formatMoney(balance)}
              </span>
            </div>
          ) : null}

          {obligations > 0 ? (
            <div className="flex items-center justify-between rounded border border-negative/30 bg-negative/5 p-3">
              <span className="text-[11px] text-muted-foreground">
                Pagos que salen ese día
              </span>
              <span className="tabular text-sm font-semibold text-negative">
                −{formatMoney(obligations)}
              </span>
            </div>
          ) : null}

          {events.length > 0 ? (
            <div className="flex flex-col divide-y divide-border overflow-hidden rounded border border-border">
              {events.map((event) => {
                const style = EVENT_KIND[event.kind];
                const Icon = style.icon;
                return (
                  <div
                    key={event.id}
                    className="flex items-start gap-2.5 bg-card px-3 py-2.5"
                  >
                    <span
                      className={cn(
                        "mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded",
                        style.chip,
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium">{event.label}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {style.label}
                        {event.meta ? ` · ${event.meta}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {event.informational || event.amount === 0 ? (
                        <Badge tone="muted" className="px-1.5 py-0 text-[8px]">
                          Recordatorio
                        </Badge>
                      ) : (
                        <span
                          className={cn(
                            "tabular text-[11px] font-medium",
                            event.amount < 0 ? "text-negative" : "text-positive",
                          )}
                        >
                          {formatMoney(event.amount, { signed: true })}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded border border-dashed border-border p-6 text-center text-[11px] text-muted-foreground">
              Día libre. Puedes registrar un movimiento si pasó algo.
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
          <TransactionDialog
            accounts={accounts}
            categories={categories}
            familyMembers={familyMembers}
            defaultDate={date}
            trigger={
              <Button>
                <Plus className="h-4 w-4" />
                Registrar movimiento
              </Button>
            }
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
