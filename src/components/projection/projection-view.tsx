"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { saveProjectionSettings } from "@/lib/actions/projection";
import { VariableEditor } from "@/components/projection/variable-editor";
import {
  ScenarioEditor,
  type ScenarioChange,
  type ScenarioDraft,
} from "@/components/projection/scenario-editor";
import { applyScenarios, type ScenarioContext } from "@/lib/finance/scenarios";
import { purchaseRateEa } from "@/lib/finance/card";
import { CreditSection, type CreditScenario } from "@/components/projection/credit-section";
import {
  scenarioColor,
  scenarioTitle,
  type ProjectionScenario,
} from "@/lib/projection-settings";
import { ChevronDown, ChevronRight, TrendingUp } from "lucide-react";
import type { ProjectionData } from "@/lib/queries";
import {
  buildCashflowProjection,
  debtBalanceByMonth,
  monthEnd,
  monthsOfRange,
  type VariableAdjustments,
  variableEvents,
} from "@/lib/finance/projection";
import { formatMoney } from "@/lib/finance/money";
import { addMonthsToKey, formatDate } from "@/lib/finance/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProjectionChart, type ProjectionSeries } from "@/components/charts/projection-chart";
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
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Lo guardado y lo que se está editando: la proyección usa lo editado en vivo.
  const [saved, setSaved] = useState<VariableAdjustments>(data.settings.variable);
  const [adjustments, setAdjustments] = useState<VariableAdjustments>(data.settings.variable);
  const dirty = JSON.stringify(adjustments) !== JSON.stringify(saved);
  const [scenarios, setScenarios] = useState<ProjectionScenario[]>(data.settings.scenarios);
  const [draft, setDraft] = useState<ScenarioDraft | null>(null);

  // Los escenarios se guardan al crearlos, activarlos o borrarlos (con el
  // variable guardado, no con el que se está editando).
  function changeScenarios(change: ScenarioChange) {
    const previous = scenarios;
    const next =
      change.kind === "add"
        ? [...scenarios, change.scenario]
        : change.kind === "toggle"
          ? scenarios.map((item) => (item.id === change.id ? { ...item, active: !item.active } : item))
          : change.kind === "update"
            ? scenarios.map((item) => (item.id === change.id ? { ...item, ...change.patch } : item))
            : scenarios.filter((item) => item.id !== change.id);
    setScenarios(next);
    startTransition(async () => {
      const result = await saveProjectionSettings({ variable: saved, scenarios: next });
      if (result.ok) {
        if (change.kind === "add") toast.success("Escenario agregado");
        if (change.kind === "update") toast.success("Escenario actualizado");
        router.refresh();
      } else {
        setScenarios(previous);
        toast.error(result.error);
      }
    });
  }

  function save() {
    startTransition(async () => {
      const result = await saveProjectionSettings({
        variable: adjustments,
        scenarios,
      });
      if (result.ok) {
        setSaved(adjustments);
        toast.success("Ajustes del gasto variable guardados");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  // Los escenarios se calculan sobre los 24 meses: el horizonte solo recorta.
  const applied = useMemo(() => {
    const ctx: ScenarioContext = {
      today: data.today,
      from: data.from,
      to: data.to,
      baseEvents: data.events,
      monthlyIncome: data.scenarioInputs.monthlyIncome,
      debts: data.scenarioInputs.debts,
      cards: data.scenarioInputs.cards,
      receivables: data.receivables,
    };
    return { ctx, ...applyScenarios(scenarios, ctx, data.debtLines) };
  }, [data, scenarios]);
  const hasScenario = scenarios.some((item) => item.active);

  const { result, scenarioResult, series, debtSeries } = useMemo(() => {
    const months = Number(horizon) || 12;
    const to = monthEnd(addMonthsToKey(data.today.slice(0, 7), months - 1));
    const base = [
      ...data.events.filter((event) => event.date <= to),
      ...variableEvents({
        spending: data.variable,
        adjustments,
        from: data.from,
        to,
        today: data.today,
      }),
    ];
    const run = (events: typeof base, lines: typeof data.debtLines) =>
      buildCashflowProjection({
        liquid: data.liquid,
        from: data.from,
        to,
        events,
        debtBalanceByMonth: debtBalanceByMonth(lines, monthsOfRange(data.from, to), data.today),
      });
    const withScenarios = (extra: typeof applied) =>
      run([...base, ...extra.events.filter((event) => event.date <= to)], extra.debtLines);
    const baseResult = run(base, data.debtLines);
    const combined = hasScenario ? withScenarios(applied) : null;

    // Una línea por escenario activo (la base con ese escenario solo), con su
    // nombre y color; con varios, además la línea de todos juntos.
    const active = scenarios
      .map((scenario, index) => ({ scenario, color: scenarioColor(scenario, index) }))
      .filter(({ scenario }) => scenario.active);
    const lines: ProjectionSeries[] =
      active.length === 1 && combined
        ? [{ id: active[0].scenario.id, name: scenarioTitle(active[0].scenario), color: active[0].color, months: combined.months }]
        : active.map(({ scenario, color }) => ({
            id: scenario.id,
            name: scenarioTitle(scenario),
            color,
            months: withScenarios({
              ...applied,
              ...applyScenarios([scenario], applied.ctx, data.debtLines),
            }).months,
          }));
    if (active.length > 1 && combined) {
      lines.push({ id: "all", name: "Todos juntos", color: "#e8e3d3", months: combined.months });
    }
    // La deuda con escenarios, solo si alguno la cambia.
    const debtChanges =
      combined?.months.some((month, index) => month.debtBalance !== baseResult.months[index]?.debtBalance) ?? false;
    const debt: ProjectionSeries | null =
      combined && debtChanges
        ? active.length === 1
          ? { id: "debt", name: `Deuda (${scenarioTitle(active[0].scenario)})`, color: active[0].color, months: combined.months }
          : { id: "debt", name: "Deuda (todos juntos)", color: "#e8e3d3", months: combined.months }
        : null;

    return { result: baseResult, scenarioResult: combined, series: lines, debtSeries: debt };
  }, [data, horizon, adjustments, applied, hasScenario, scenarios]);

  // Con escenarios activos, las tarjetas y la tabla muestran el escenario y
  // comparan con la base; el gráfico muestra los dos.
  const shown = scenarioResult ?? result;
  const lastMonth = shown.months[shown.months.length - 1];
  const baseLast = result.months[result.months.length - 1];
  const vsBase = (base: number) => (hasScenario ? ` · base ${formatMoney(base)}` : "");
  // Créditos nuevos de los escenarios activos, para "¿Me lo aprobarían?".
  const credits: CreditScenario[] = scenarios.flatMap((scenario, index) => {
    if (!scenario.active || (scenario.type !== "loan" && scenario.type !== "card_purchase")) return [];
    const installment = applied.outcomes.get(scenario.id)?.newInstallment;
    if (!installment) return [];
    return [
      {
        id: scenario.id,
        title: scenarioTitle(scenario),
        color: scenarioColor(scenario, index),
        installment,
        rateEa:
          scenario.type === "loan" ? scenario.rateEa : (scenario.rateEa ?? purchaseRateEa(scenario.installments)),
        termMonths: scenario.type === "loan" ? scenario.termMonths : scenario.installments,
      },
    ];
  });
  const openScenarioForm = (next: ScenarioDraft) => {
    setDraft(next);
    document.getElementById("escenarios")?.scrollIntoView({ behavior: "smooth" });
  };

  const payoffOverride = new Map(
    [...applied.outcomes.entries()]
      .filter(([id]) => scenarios.find((item) => item.id === id)?.active)
      .flatMap(([, outcome]) => (outcome.payoff ? [[outcome.payoff.debtId, outcome.payoff.payoffDate] as const] : [])),
  );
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
      {data.settingsWarning ? (
        <p className="rounded border border-warning/20 bg-warning/5 px-3 py-2 text-xs text-warning">
          {data.settingsWarning}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Saldo al final"
          value={formatMoney(shown.finalBalance)}
          sub={`${lastMonth?.label ?? ""}${vsBase(result.finalBalance)}`}
        />
        <Stat
          label="Día más apretado"
          value={formatMoney(shown.tightest.balance)}
          tone={shown.tightest.balance < 0 ? "negative" : "default"}
          sub={`${shown.tightest.date <= data.today ? "hoy" : formatDate(shown.tightest.date, "d MMM yyyy")}${vsBase(result.tightest.balance)}`}
        />
        <Stat
          label="Primer día en negativo"
          value={
            shown.firstNegative
              ? formatDate(shown.firstNegative, "d MMM yyyy")
              : "Ninguno"
          }
          tone={shown.firstNegative ? "negative" : "positive"}
          sub={
            hasScenario
              ? `base: ${result.firstNegative ? formatDate(result.firstNegative, "d MMM yyyy") : "ninguno"}`
              : undefined
          }
        />
        <Stat
          label="Deuda al final"
          value={formatMoney(lastMonth?.debtBalance ?? 0)}
          tone="negative"
          sub={`hoy ${formatMoney(debtToday)}${vsBase(baseLast?.debtBalance ?? 0)}`}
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
            <ProjectionChart data={result.months} series={series} debtSeries={debtSeries} height={260} />
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Cuándo termina cada deuda</CardTitle>
            </CardHeader>
            <CardContent>
              {sortedDebts.map((debt) => ({ ...debt, payoffDate: payoffOverride.get(debt.id) ?? debt.payoffDate, changed: payoffOverride.has(debt.id) })).map((debt) => (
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
                          : `termina ${formatDate(debt.payoffDate, "MMM yyyy")}${debt.changed ? " con el abono" : ""}`}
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
                  No entra en la base. Si esperas ese cobro, agrégalo como escenario.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => openScenarioForm({ type: "receivable", receivable: "all" })}
                >
                  Simular estos cobros
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <div id="escenarios" className="scroll-mt-20">
      <ScenarioEditor
        scenarios={scenarios}
        outcomes={applied.outcomes}
        debts={data.scenarioInputs.debts}
        cards={data.scenarioInputs.cards}
        receivables={data.receivables}
        monthlyIncome={data.scenarioInputs.monthlyIncome}
        currentMonth={data.today.slice(0, 7)}
        pending={pending}
        draft={draft}
        onChange={changeScenarios}
      />
      </div>

      <CreditSection
        capacity={data.capacity}
        credits={credits}
        tightest={shown.tightest}
        firstNegative={shown.firstNegative}
        today={data.today}
        onTryCredit={() => openScenarioForm({ type: "loan" })}
      />

      <Card>
        <CardHeader>
          <CardTitle>{hasScenario ? "Mes a mes (con escenarios)" : "Mes a mes"}</CardTitle>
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
                  {hasScenario ? <TableHead className="text-right">Escenarios</TableHead> : null}
                  <TableHead className="text-right">Saldo al cierre</TableHead>
                  <TableHead className="text-right">
                    <MinimumHint />
                  </TableHead>
                  <TableHead className="text-right">Deuda</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.months.map((month) => (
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
                      {hasScenario ? (
                        <TableCell
                          className={`tabular text-right text-[11px] ${amountColor(month.byGroup.scenario)}`}
                        >
                          {formatMoney(month.byGroup.scenario, { compact: true })}
                        </TableCell>
                      ) : null}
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
                        <TableCell colSpan={hasScenario ? 12 : 11} className="bg-muted/20 p-0">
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

      <VariableEditor
        spending={data.variable}
        value={adjustments}
        onChange={setAdjustments}
        dirty={dirty}
        pending={pending}
        onSave={save}
        onDiscard={() => setAdjustments(saved)}
      />
    </div>
  );
}
