"use client";

import { useMemo, useState } from "react";
import { CalendarClock, Table2 } from "lucide-react";
import type { DebtWithMetrics } from "@/lib/queries";
import { buildSchedule } from "@/lib/finance/amortization";
import { formatDate, humanMonthDiff } from "@/lib/finance/dates";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function AmortizationDialog({
  debt,
  trigger,
}: {
  debt: DebtWithMetrics;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [extra, setExtra] = useState(centsToInput(debt.extra_payment));
  const [showAll, setShowAll] = useState(false);

  // El mismo cronograma de "Pagos por fecha" y del calendario; solo se recalcula
  // si pruebas otro abono extra.
  const schedule = useMemo(() => {
    const extraPayment = parseAmountToCents(extra) ?? 0;
    if (extraPayment === debt.extra_payment) return debt.schedule;
    return buildSchedule({ ...debt.scheduleInput, extraPayment });
  }, [debt, extra]);

  const rows = showAll ? schedule.rows : schedule.rows.slice(0, 18);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            <Table2 className="h-3.5 w-3.5" />
            Ver amortización
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{debt.name} · tabla de amortización</DialogTitle>
          <DialogDescription>
            Sistema francés con tasa {debt.annual_rate_ea}% EA. Ajusta el abono extra para ver
            cuánto ahorras en intereses y tiempo.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Cuota</p>
            <p className="tabular mt-0.5 text-sm font-semibold">
              {formatMoney(schedule.monthlyPayment)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Intereses</p>
            <p className="tabular mt-0.5 text-sm font-semibold text-negative">
              {formatMoney(schedule.totalInterest)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Plazo</p>
            <p className="mt-0.5 text-sm font-semibold">{humanMonthDiff(schedule.months)}</p>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Libre el</p>
            <p className="mt-0.5 text-sm font-semibold">
              {schedule.payoffDate ? formatDate(schedule.payoffDate, "MMM yyyy") : "—"}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div className="w-56">
            <label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Abono extra mensual
            </label>
            <Input
              value={extra}
              onChange={(event) => setExtra(event.target.value)}
              inputMode="decimal"
              className="mt-1 h-9"
            />
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="muted">{schedule.rows.length} cuotas</Badge>
            {schedule.warning ? <Badge tone="warning">{schedule.warning}</Badge> : null}
            <Badge tone="positive">
              <CalendarClock className="h-2.5 w-2.5" />
              {schedule.payoffDate ? formatDate(schedule.payoffDate) : "—"}
            </Badge>
          </div>
        </div>

        <div className="mt-3 max-h-80 overflow-auto rounded-xl border border-border">
          <Table>
            <TableHeader className="sticky top-0 bg-card">
              <TableRow className="hover:bg-transparent">
                <TableHead>#</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead className="text-right">Cuota</TableHead>
                <TableHead className="text-right">Interés</TableHead>
                <TableHead className="text-right">Capital</TableHead>
                <TableHead className="text-right">Extra</TableHead>
                <TableHead className="text-right">Saldo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.n}>
                  <TableCell className="text-[10px] text-muted-foreground">{row.n}</TableCell>
                  <TableCell className="whitespace-nowrap text-[11px]">
                    {formatDate(row.date, "d MMM yy")}
                  </TableCell>
                  <TableCell className="tabular text-right text-[11px]">
                    {formatMoney(row.payment)}
                  </TableCell>
                  <TableCell className="tabular text-right text-[11px] text-negative">
                    {formatMoney(row.interest)}
                  </TableCell>
                  <TableCell className="tabular text-right text-[11px]">
                    {formatMoney(row.principal)}
                  </TableCell>
                  <TableCell className="tabular text-right text-[11px] text-positive">
                    {row.extra > 0 ? formatMoney(row.extra) : "—"}
                  </TableCell>
                  <TableCell className="tabular text-right text-[11px] text-muted-foreground">
                    {formatMoney(row.balance)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {schedule.rows.length > 18 ? (
          <div className="mt-2 text-center">
            <Button variant="ghost" size="sm" onClick={() => setShowAll((value) => !value)}>
              {showAll ? "Mostrar menos" : `Ver las ${schedule.rows.length} cuotas`}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
