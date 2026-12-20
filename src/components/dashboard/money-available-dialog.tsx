"use client";

import { Landmark, Info } from "lucide-react";
import type { Account } from "@/lib/types";
import type { CalendarEvent } from "@/lib/finance/calendar";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * Explica de dónde sale "Dinero disponible": suma de cuentas líquidas y,
 * aparte, lo que queda libre después de las obligaciones hasta la nómina.
 */
export function MoneyAvailableDialog({
  accounts,
  pendingEvents,
  availableNow,
  nextSalary,
  trigger,
}: {
  accounts: Account[];
  pendingEvents: CalendarEvent[];
  availableNow: number;
  nextSalary: string | null;
  trigger?: React.ReactNode;
}) {
  const total = accounts.reduce((sum, account) => sum + account.balance, 0);

  return (
    <Dialog>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px]">
            Ver desglose
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>¿De dónde sale tu dinero disponible?</DialogTitle>
          <DialogDescription>
            Es la suma del saldo real de tus cuentas de efectivo, banco y ahorros. Las tarjetas
            de crédito no se suman: son deuda, no dinero.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="rounded border border-border bg-[#0e0f0c] p-3">
            <p className="tv-label mb-2 text-[9px] text-muted-foreground">En tus cuentas</p>
            <div className="flex flex-col gap-1.5">
              {accounts.map((account) => (
                <div key={account.id} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px]">
                    <Landmark className="h-3 w-3 text-muted-foreground" />
                    {account.name}
                    <span className="text-[9px] uppercase text-muted-foreground">
                      {account.type === "cash"
                        ? "efectivo"
                        : account.type === "savings"
                          ? "ahorros"
                          : "banco"}
                    </span>
                  </span>
                  <span className="tabular text-[11px] font-medium">
                    {formatMoney(account.balance)}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-border pt-2 text-[11px]">
              <span className="font-medium">Total disponible</span>
              <span className="tabular font-semibold">{formatMoney(total)}</span>
            </div>
          </div>

          <div className="rounded border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="tv-label text-[9px] text-muted-foreground">
                Obligaciones hasta{" "}
                {nextSalary ? formatDate(nextSalary, "d MMM") : "el próximo pago"}
              </p>
              <span className="tabular text-[11px] font-medium text-negative">
                −{formatMoney(pendingEvents.reduce((s, e) => s + Math.abs(e.amount), 0))}
              </span>
            </div>
            {pendingEvents.length === 0 ? (
              <p className="mt-2 text-[11px] text-muted-foreground">
                No hay pagos pendientes antes de la nómina.
              </p>
            ) : (
              <div className="mt-2 flex flex-col gap-1">
                {pendingEvents.map((event) => (
                  <div
                    key={event.id}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="min-w-0 truncate text-muted-foreground">
                      {event.reserved ? null : (
                        <>
                          <span className="capitalize">{formatDate(event.date, "d MMM")}</span> ·{" "}
                        </>
                      )}
                      {event.label}
                    </span>
                    <span className="tabular shrink-0">{formatMoney(event.amount, { signed: true })}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded border border-primary/40 bg-primary/5 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium">Libre hasta el pago</span>
              <span
                className={`tabular text-base font-semibold ${
                  availableNow < 0 ? "text-negative" : ""
                }`}
              >
                {formatMoney(availableNow)}
              </span>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
              Es lo que te queda del total disponible después de esos pagos. Si es negativo,
              necesitas cubrirlo con el próximo ingreso.
            </p>
          </div>

          <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            Las cuentas de tarjeta (como NU) no se restan de este número: su saldo es una deuda
            que se controla en la sección Deudas.
          </p>
        </div>

        <DialogFooter>
          <DialogTrigger asChild>
            <Button variant="outline">Cerrar</Button>
          </DialogTrigger>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
