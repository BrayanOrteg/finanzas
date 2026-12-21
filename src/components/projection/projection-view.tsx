"use client";

import { useMemo, useState } from "react";
import { CalendarRange, Sparkles, TrendingUp } from "lucide-react";
import { buildProjection, type ProjectionInput } from "@/lib/finance/projection";
import type { PayoffDebtInput } from "@/lib/finance/payoff";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { nowMonthKey } from "@/lib/finance/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ProjectionChart } from "@/components/charts/projection-chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const PRESETS = [
  { key: "conservador", label: "Conservador", income: -2, expenses: 4 },
  { key: "base", label: "Base", income: 0, expenses: 0 },
  { key: "optimista", label: "Optimista", income: 6, expenses: 0 },
] as const;

export function ProjectionView({
  defaultIncome,
  incomeByMonth,
  defaultExpenses,
  defaultLiquid,
  familyNet,
  debts,
  staticDebt = 0,
  thirdPartyDebt = 0,
}: {
  defaultIncome: number;
  /** Ingreso programado mes a mes (con pausas); null = no hay regla del sueldo. */
  incomeByMonth: number[] | null;
  defaultExpenses: number;
  defaultLiquid: number;
  familyNet: number;
  debts: PayoffDebtInput[];
  staticDebt?: number;
  thirdPartyDebt?: number;
}) {
  const [horizon, setHorizon] = useState("12");
  const [income, setIncome] = useState(centsToInput(defaultIncome));
  // Mientras no escribas un ingreso, cada mes usa el que tiene programado.
  const [incomeEdited, setIncomeEdited] = useState(false);
  const scheduledIncome = incomeEdited ? null : incomeByMonth;
  const [expenses, setExpenses] = useState(centsToInput(defaultExpenses));
  const [incomeGrowth, setIncomeGrowth] = useState("0");
  const [expenseGrowth, setExpenseGrowth] = useState("0");
  const [extraDebt, setExtraDebt] = useState("0");
  const [preset, setPreset] = useState<string>("base");

  const input: ProjectionInput = useMemo(
    () => ({
      startMonth: nowMonthKey(),
      months: Number(horizon) || 12,
      liquidBalance: defaultLiquid,
      monthlyIncomeByMonth: scheduledIncome ?? [Math.max(0, parseAmountToCents(income) ?? 0)],
      monthlyExpenses: Math.max(0, parseAmountToCents(expenses) ?? 0),
      familyNet,
      incomeGrowthPct: Number(incomeGrowth) || 0,
      expenseGrowthPct: Number(expenseGrowth) || 0,
      extraDebtPayment: Math.max(0, parseAmountToCents(extraDebt) ?? 0),
      debts,
      staticDebt,
      thirdPartyDebt,
    }),
    [horizon, income, scheduledIncome, expenses, incomeGrowth, expenseGrowth, extraDebt, defaultLiquid, familyNet, debts, staticDebt, thirdPartyDebt],
  );

  const rows = useMemo(() => buildProjection(input), [input]);
  const last = rows[rows.length - 1];
  const totalSavings = rows.reduce((sum, row) => sum + row.savings, 0);
  const initialDebt =
    debts.reduce((sum, debt) => sum + debt.balance, 0) +
    staticDebt -
    thirdPartyDebt;
  const finalDebt = last?.debtBalance ?? 0;

  function applyPreset(key: (typeof PRESETS)[number]["key"]) {
    const selected = PRESETS.find((item) => item.key === key);
    if (!selected) return;
    setPreset(key);
    setIncomeGrowth(String(selected.income));
    setExpenseGrowth(String(selected.expenses));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              Escenario
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Parte de tu promedio real y ajusta lo que esperas.
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Ingreso mensual"
                hint={scheduledIncome ? "Según tus recurrentes, mes a mes" : undefined}
              >
                <Input
                  value={income}
                  onChange={(event) => {
                    setIncome(event.target.value);
                    setIncomeEdited(true);
                  }}
                  inputMode="decimal"
                />
              </Field>
              <Field label="Gasto mensual">
                <Input
                  value={expenses}
                  onChange={(event) => setExpenses(event.target.value)}
                  inputMode="decimal"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Crecimiento ingresos (% anual)">
                <Input
                  type="number"
                  value={incomeGrowth}
                  onChange={(event) => {
                    setIncomeGrowth(event.target.value);
                    setPreset("custom");
                  }}
                />
              </Field>
              <Field label="Crecimiento gastos (% anual)">
                <Input
                  type="number"
                  value={expenseGrowth}
                  onChange={(event) => {
                    setExpenseGrowth(event.target.value);
                    setPreset("custom");
                  }}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Horizonte">
                <Select value={horizon} onChange={(event) => setHorizon(event.target.value)}>
                  <option value="6">6 meses</option>
                  <option value="12">12 meses</option>
                  <option value="24">24 meses</option>
                </Select>
              </Field>
              <Field label="Abono extra a deudas">
                <Input
                  value={extraDebt}
                  onChange={(event) => setExtraDebt(event.target.value)}
                  inputMode="decimal"
                />
              </Field>
            </div>

            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Escenarios rápidos
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESETS.map((item) => (
                  <Button
                    key={item.key}
                    size="sm"
                    variant={preset === item.key ? "default" : "outline"}
                    onClick={() => applyPreset(item.key)}
                    className="h-7 text-[10px]"
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-background/40 p-3 text-[10px] leading-relaxed text-muted-foreground">
              {scheduledIncome
                ? "La proyección usa los ingresos que tienes programados (si pausas el sueldo, esos meses no cuentan), tu gasto promedio de los últimos 3 meses"
                : "La proyección usa tu promedio de los últimos 3 meses"}
              , tus deudas actuales y el plan de pago simulado. No incluye imprevistos ni nuevas
              deudas.
              {staticDebt > 0 ? (
                <>
                  <br />
                  <br />
                  <span className="font-medium text-foreground">
                    {formatMoney(staticDebt)} de tu saldo de tarjetas todavía no tiene cuotas
                    detalladas
                  </span>
                  : esa plata se mantiene fija en la trayectoria porque todavía no hay cuotas
                  registradas para pagarla. Detalla esas compras como deudas para que el plan de
                  pago y la proyección del patrimonio sean exactos.
                </>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4 lg:col-span-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Saldo líquido final
              </p>
              <p className="tabular mt-1 text-lg font-semibold text-primary">
                {last ? formatMoney(last.liquid) : "—"}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-background/40 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Patrimonio neto
              </p>
              <p className="tabular mt-1 text-lg font-semibold">
                {last ? formatMoney(last.netWorth) : "—"}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-background/40 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Deuda al final
              </p>
              <p className="tabular mt-1 text-lg font-semibold text-negative">
                {formatMoney(finalDebt)}
              </p>
            </div>
          </div>

          <Card>
            <CardHeader className="flex-row items-start justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-primary" />
                  Evolución proyectada
                </CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Saldo líquido vs. deuda total
                </p>
              </div>
              <Badge tone="muted">
                <CalendarRange className="mr-1 h-3 w-3" />
                {rows.length} meses
              </Badge>
            </CardHeader>
            <CardContent>
              <ProjectionChart data={rows} height={230} />
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader className="flex-row items-start justify-between">
          <div>
            <CardTitle>Mes a mes</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Ahorro acumulado en el periodo: {formatMoney(totalSavings)}
            </p>
          </div>
          <Badge tone="muted">
            Deuda inicial {formatMoney(initialDebt, { compact: true })} →{" "}
            {formatMoney(finalDebt, { compact: true })}
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="max-h-[420px] overflow-auto rounded-xl border border-border">
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Mes</TableHead>
                  <TableHead className="text-right">Ingresos</TableHead>
                  <TableHead className="text-right">Gastos</TableHead>
                  <TableHead className="text-right">Deudas</TableHead>
                  <TableHead className="text-right">Ahorro</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                  <TableHead className="text-right">Deuda</TableHead>
                  <TableHead className="text-right">Patrimonio</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.month}>
                    <TableCell className="whitespace-nowrap text-[11px] font-medium capitalize">
                      {row.label}
                    </TableCell>
                    <TableCell className="tabular text-right text-[11px] text-positive">
                      {formatMoney(row.income, { compact: true })}
                    </TableCell>
                    <TableCell className="tabular text-right text-[11px] text-negative">
                      {formatMoney(row.expenses, { compact: true })}
                    </TableCell>
                    <TableCell className="tabular text-right text-[11px]">
                      {formatMoney(row.debtPayment, { compact: true })}
                    </TableCell>
                    <TableCell
                      className={`tabular text-right text-[11px] ${
                        row.savings >= 0 ? "text-positive" : "text-negative"
                      }`}
                    >
                      {formatMoney(row.savings, { compact: true, signed: true })}
                    </TableCell>
                    <TableCell className="tabular text-right text-[11px] font-medium">
                      {formatMoney(row.liquid, { compact: true })}
                    </TableCell>
                    <TableCell className="tabular text-right text-[11px] text-muted-foreground">
                      {formatMoney(row.debtBalance, { compact: true })}
                    </TableCell>
                    <TableCell className="tabular text-right text-[11px]">
                      {formatMoney(row.netWorth, { compact: true })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
