"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, TrendingUp } from "lucide-react";
import type { ProjectionData } from "@/lib/queries";
import {
  buildCashflowProjection,
  categoryMonthly,
  debtBalanceByMonth,
  monthEnd,
  monthsOfRange,
  NO_ADJUSTMENTS,
  variableEvents,
} from "@/lib/finance/projection";
import { formatMoney } from "@/lib/finance/money";
import { addMonthsToKey, formatDate } from "@/lib/finance/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ProjectionChart } from "@/components/charts/projection-chart";
import { MinimumHint, MonthBreakdown } from "@/components/projection/month-breakdown";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function amountColor(cents: number): string {
  if (cents < 0) return "text-negative";
  if (cents > 0) return "text-positive";
  return "";
}

function Stat({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "default" | "negative" | "positive";
}) {
  const toneClass =
    tone === "negative"
      ? "text-negative"
      : tone === "positive"
        ? "text-positive"
        : "";
  return (
    <div className="rounded-xl border border-border bg-background/40 p-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className={`tabular mt-1 text-lg font-semibold ${toneClass}`}>
        {value}
      </p>
      {sub ? (
        <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>
      ) : null}
    </div>
  );
}

export function ProjectionView({ data }: { data: ProjectionData }) {
  const [horizon, setHorizon] = useState("12");
  const [openMonth, setOpenMonth] = useState<string | null>(null);

  const result = useMemo(() => {
    const months = Number(horizon) || 12;
    const to = monthEnd(addMonthsToKey(data.today.slice(0, 7), months - 1));
    const events = [
      ...data.events.filter((event) => event.date <= to),
      ...variableEvents({
        spending: data.variable,
        adjustments: NO_ADJUSTMENTS,
        from: data.from,
        to,
        today: data.today,
      }),
    ];
    return buildCashflowProjection({
      liquid: data.liquid,
      from: data.from,
      to,
      events,
      debtBalanceByMonth: debtBalanceByMonth(
        data.debtLines,
        monthsOfRange(data.from, to),
        data.today,
      ),
    });
  }, [data, horizon]);

  const lastMonth = result.months[result.months.length - 1];
  const debtToday = data.debtLines.reduce(
    (sum, line) => sum + line.balanceToday,
    0,
  );

  const sortedDebts = useMemo(
    () =>
      [...data.debts].sort((a, b) => {
        if (a.payoffDate === null && b.payoffDate === null)
          return a.name.localeCompare(b.name);
        if (a.payoffDate === null) return 1;
        if (b.payoffDate === null) return -1;
        return (
          a.payoffDate.localeCompare(b.payoffDate) ||
          a.name.localeCompare(b.name)
        );
      }),
    [data.debts],
  );

  const totalReceivables = data.receivables.reduce(
    (sum, item) => sum + item.amount,
    0,
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Saldo al final"
          value={formatMoney(result.finalBalance)}
          sub={lastMonth?.label}
        />
        <Stat
          label="Día más apretado"
          value={formatMoney(result.tightest.balance)}
          tone={result.tightest.balance < 0 ? "negative" : "default"}
          sub={formatDate(result.tightest.date, "d MMM yyyy")}
        />
        <Stat
          label="Primer día en negativo"
          value={
            result.firstNegative
              ? formatDate(result.firstNegative, "d MMM yyyy")
              : "Ninguno"
          }
          tone={result.firstNegative ? "negative" : "positive"}
        />
        <Stat
          label="Deuda al final"
          value={formatMoney(lastMonth?.debtBalance ?? 0)}
          tone="negative"
          sub={`hoy ${formatMoney(debtToday)}`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              Evolución
            </CardTitle>
            <div className="w-32">
              <Select
                value={horizon}
                onChange={(event) => setHorizon(event.target.value)}
                className="h-9"
              >
                <option value="3">3 meses</option>
                <option value="6">6 meses</option>
                <option value="12">12 meses</option>
                <option value="24">24 meses</option>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            <ProjectionChart data={result.months} height={240} />
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Cuándo termina cada deuda</CardTitle>
            </CardHeader>
            <CardContent>
              {sortedDebts.map((debt) => (
                <div
                  key={debt.id}
                  className="flex items-center justify-between gap-3 border-b border-border/60 py-2 last:border-0"
                >
                  <span className="text-sm">{debt.name}</span>
                  <span className="text-right">
                    {debt.fromOther ? (
                      <Badge tone="muted">De otro</Badge>
                    ) : (
                      <span className="tabular text-sm font-medium">
                        {formatMoney(debt.myBalance)}
                      </span>
                    )}
                    <span className="block text-[10px] text-muted-foreground">
                      {!debt.payoffDate
                        ? "sin fecha"
                        : debt.payoffDate < data.today
                          ? `atrasada: debía terminar en ${formatDate(debt.payoffDate, "MMM yyyy")}`
                          : `termina ${formatDate(debt.payoffDate, "MMM yyyy")}`}
                    </span>
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>

          {data.receivables.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Lo que te deben</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="tabular mb-2 text-lg font-semibold text-positive">
                  {formatMoney(totalReceivables)}
                </p>
                {data.receivables.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 border-b border-border/60 py-2 last:border-0"
                  >
                    <span className="text-sm">
                      {item.memberName}
                      <span className="block text-[10px] text-muted-foreground">
                        {item.description}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="tabular text-sm">
                        {formatMoney(item.amount)}
                      </span>
                      <span className="block text-[10px] text-muted-foreground">
                        {item.dueDate
                          ? `para el ${formatDate(item.dueDate, "d MMM yyyy")}`
                          : "sin fecha"}
                      </span>
                    </span>
                  </div>
                ))}
                <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
                  No entra en la proyección: si esperas ese cobro, pronto podrás
                  agregarlo como escenario.
                </p>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Mes a mes</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Mes</TableHead>
                  <TableHead className="text-right">Ingresos</TableHead>
                  <TableHead className="text-right">Gastos fijos</TableHead>
                  <TableHead className="text-right">Variable</TableHead>
                  <TableHead className="text-right">Cuotas</TableHead>
                  <TableHead className="text-right">Tarjeta</TableHead>
                  <TableHead className="text-right">Familia</TableHead>
                  <TableHead className="text-right">Plan</TableHead>
                  <TableHead className="text-right">Saldo al cierre</TableHead>
                  <TableHead className="text-right">
                    <MinimumHint />
                  </TableHead>
                  <TableHead className="text-right">Deuda</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.months.map((month) => (
                  <Fragment key={month.month}>
                    <TableRow
                      className="cursor-pointer"
                      onClick={() =>
                        setOpenMonth(
                          openMonth === month.month ? null : month.month,
                        )
                      }
                    >
                      <TableCell className="whitespace-nowrap text-[11px] font-medium capitalize">
                        <span className="inline-flex items-center gap-1">
                          {openMonth === month.month ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                          {month.label}
                        </span>
                      </TableCell>
                      <TableCell
                        className={`tabular text-right text-[11px] ${amountColor(month.byGroup.income)}`}
                      >
                        {formatMoney(month.byGroup.income, { compact: true })}
                      </TableCell>
                      <TableCell
                        className={`tabular text-right text-[11px] ${amountColor(month.byGroup.fixed)}`}
                      >
                        {formatMoney(month.byGroup.fixed, { compact: true })}
                      </TableCell>
                      <TableCell
                        className={`tabular text-right text-[11px] ${amountColor(month.byGroup.variable)}`}
                      >
                        {formatMoney(month.byGroup.variable, { compact: true })}
                      </TableCell>
                      <TableCell
                        className={`tabular text-right text-[11px] ${amountColor(month.byGroup.debt)}`}
                      >
                        {formatMoney(month.byGroup.debt, { compact: true })}
                      </TableCell>
                      <TableCell
                        className={`tabular text-right text-[11px] ${amountColor(month.byGroup.card)}`}
                      >
                        {formatMoney(month.byGroup.card, { compact: true })}
                      </TableCell>
                      <TableCell
                        className={`tabular text-right text-[11px] ${amountColor(month.byGroup.family)}`}
                      >
                        {formatMoney(month.byGroup.family, { compact: true })}
                      </TableCell>
                      <TableCell
                        className={`tabular text-right text-[11px] ${amountColor(month.byGroup.plan)}`}
                      >
                        {formatMoney(month.byGroup.plan, { compact: true })}
                      </TableCell>
                      <TableCell className="tabular text-right text-[11px] font-medium">
                        {formatMoney(month.closing, { compact: true })}
                      </TableCell>
                      <TableCell className="text-right text-[11px]">
                        <span
                          className={`tabular ${month.minBalance < 0 ? "text-negative" : ""}`}
                        >
                          {formatMoney(month.minBalance, { compact: true })}
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          {formatDate(month.minBalanceDate, "d MMM")}
                        </span>
                      </TableCell>
                      <TableCell className="tabular text-right text-[11px] text-muted-foreground">
                        {formatMoney(month.debtBalance, { compact: true })}
                      </TableCell>
                    </TableRow>
                    {openMonth === month.month ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={11} className="bg-muted/20 p-0">
                          <MonthBreakdown month={month} />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Gasto variable por categoría</CardTitle>
          {data.variable.windowDays > 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Promedio de {data.variable.windowDays} días (desde{" "}
              {formatDate(data.variable.windowStart ?? "", "d MMM")})
            </p>
          ) : null}
        </CardHeader>
        <CardContent>
          {data.variable.windowDays === 0 ? (
            <p className="rounded border border-warning/20 bg-warning/5 px-3 py-2 text-xs text-warning">
              Todavía no hay gastos para calcular el promedio.
            </p>
          ) : data.variable.windowDays < 30 ? (
            <p className="rounded border border-warning/20 bg-warning/5 px-3 py-2 text-xs text-warning">
              Hay menos de 30 días de historial: el promedio todavía es frágil.
            </p>
          ) : null}

          {data.variable.categories.map((category) => (
            <div
              key={category.id}
              className="flex items-center justify-between gap-3 border-b border-border/60 py-2 last:border-0"
            >
              <span className="flex items-center gap-2 text-sm">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: category.color }}
                />
                {category.name}
              </span>
              <span className="text-right">
                <span className="tabular text-sm">
                  {formatMoney(categoryMonthly(category, NO_ADJUSTMENTS, 30))} /
                  mes
                </span>
                <span className="block text-[10px] text-muted-foreground">
                  este mes {formatMoney(category.spentThisMonth)}
                </span>
              </span>
            </div>
          ))}

          {data.variable.installments.windowTotal > 0 ? (
            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              Ya se descontaron{" "}
              {formatMoney(data.variable.installments.windowTotal)} de compras
              con tarjeta que son deudas a cuotas: sus cuotas salen en Cuotas.
            </p>
          ) : null}
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Es consumo: incluye lo que pagas con tarjeta.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
