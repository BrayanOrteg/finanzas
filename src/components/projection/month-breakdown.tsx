"use client";

import { Info } from "lucide-react";
import type { ProjectionEvent, ProjectionGroup, ProjectionMonth } from "@/lib/finance/projection";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";

const GROUP_LABELS: Record<ProjectionGroup, string> = {
  income: "Ingresos",
  fixed: "Gastos fijos",
  debt: "Cuotas",
  card: "Tarjeta sin cuotas",
  family: "Familia",
  plan: "Plan de compras",
  variable: "Gasto variable",
  scenario: "Escenarios",
};

/** Salidas que van a pasar sí o sí: tienen monto y fecha conocidos. */
const SURE_GROUPS: ProjectionGroup[] = ["fixed", "debt", "card"];
/** Salidas posibles: pueden cambiar de monto o de fecha, o no pasar. */
const POSSIBLE_GROUPS: ProjectionGroup[] = ["family", "plan", "variable", "scenario"];

function tone(cents: number): string {
  if (cents < 0) return "text-negative";
  if (cents > 0) return "text-positive";
  return "";
}

function sum(month: ProjectionMonth, groups: ProjectionGroup[]): number {
  return groups.reduce((total, group) => total + month.byGroup[group], 0);
}

function EventLine({ event, compact = false }: { event: ProjectionEvent; compact?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <span className="w-12 shrink-0 whitespace-nowrap text-muted-foreground">
        {formatDate(event.date, "d MMM")}
      </span>
      <span className="flex-1">{event.label}</span>
      {event.meta && !compact ? (
        <span className="hidden text-muted-foreground sm:inline">{event.meta}</span>
      ) : null}
      <span className={`tabular ${tone(event.amount)}`}>
        {formatMoney(event.amount, { signed: true })}
      </span>
    </div>
  );
}

function GroupBlock({ month, group }: { month: ProjectionMonth; group: ProjectionGroup }) {
  const events = month.events.filter((event) => event.group === group);
  if (group === "variable") {
    if (!month.byGroup.variable) return null;
    return (
      <div className="mb-2">
        <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          {GROUP_LABELS.variable}
        </p>
        <div className="flex items-baseline justify-between gap-3 py-0.5">
          <span className="flex-1">Tu promedio por categoría, repartido día a día</span>
          <span className="tabular text-negative">
            {formatMoney(month.byGroup.variable, { signed: true })}
          </span>
        </div>
      </div>
    );
  }
  if (!events.length) return null;
  return (
    <div className="mb-2">
      <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {GROUP_LABELS[group]}
      </p>
      {events.map((event) => (
        <EventLine key={event.id} event={event} />
      ))}
    </div>
  );
}

function TotalLine({
  label,
  value,
  strong = false,
  hint,
}: {
  label: string;
  value: number;
  strong?: boolean;
  hint?: string;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-3 border-t border-border py-1.5 ${
        strong ? "font-semibold" : "font-medium"
      }`}
    >
      <span>
        {label}
        {hint ? <span className="ml-1 font-normal text-muted-foreground">· {hint}</span> : null}
      </span>
      <span className={`tabular ${strong ? "" : tone(value)}`}>
        {formatMoney(value, { signed: !strong })}
      </span>
    </div>
  );
}

/**
 * Cómo se llega al saldo más bajo del mes: lo que había, lo que entró y salió
 * hasta ese día, y lo que llega después.
 */
function MinimumPath({ month, nextIncome }: { month: ProjectionMonth; nextIncome: ProjectionEvent | null }) {
  const until = month.events.filter((event) => event.date <= month.minBalanceDate);
  const dropped = month.minBalance < month.opening;
  return (
    <div className="mt-3 rounded-lg border border-border bg-background/60 p-3">
      <p className="mb-1 flex items-center gap-1.5 font-medium">
        <Info className="h-3.5 w-3.5 text-primary" />
        Cómo se llega al mínimo del mes
      </p>
      {!dropped ? (
        <p className="text-muted-foreground">
          Este mes el saldo nunca baja de lo que tenías al empezarlo ({formatMoney(month.opening)}):
          lo que entra llega antes de lo que sale.
        </p>
      ) : (
        <>
          <p className="mb-2 text-muted-foreground">
            El saldo más bajo es {formatMoney(month.minBalance)} el{" "}
            {formatDate(month.minBalanceDate, "d MMM")}. Es lo que queda después de todo lo que
            sale antes de esa fecha
            {nextIncome
              ? `, justo antes de que entre ${nextIncome.label.toLowerCase()} el ${formatDate(nextIncome.date, "d MMM")}`
              : ""}
            .
          </p>
          <div className="flex items-baseline justify-between gap-3 py-0.5">
            <span className="flex-1">Saldo al empezar el mes</span>
            <span className="tabular">{formatMoney(month.opening)}</span>
          </div>
          {until.map((event) => (
            <EventLine key={event.id} event={event} compact />
          ))}
          {month.variableUntilMin ? (
            <div className="flex items-baseline justify-between gap-3 py-0.5">
              <span className="w-12 shrink-0 text-muted-foreground">hasta {formatDate(month.minBalanceDate, "d")}</span>
              <span className="flex-1">Gasto variable de esos días</span>
              <span className="tabular text-negative">
                {formatMoney(month.variableUntilMin, { signed: true })}
              </span>
            </div>
          ) : null}
          <TotalLine label="Mínimo del mes" value={month.minBalance} strong />
        </>
      )}
    </div>
  );
}

/**
 * Desglose de un mes: con cuánta plata arranca, lo que entra, lo que sale seguro
 * y lo que puede salir, hasta el saldo al cierre.
 */
export function MonthBreakdown({ month }: { month: ProjectionMonth }) {
  const income = month.byGroup.income;
  const sure = sum(month, SURE_GROUPS);
  const possible = sum(month, POSSIBLE_GROUPS);
  const nextIncome =
    month.events.find((event) => event.amount > 0 && event.date > month.minBalanceDate) ?? null;

  return (
    <div className="grid gap-4 px-4 py-3 text-[11px] lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div>
        <div className="flex items-baseline justify-between gap-3 pb-1.5 font-medium">
          <span>Saldo al empezar el mes</span>
          <span className="tabular">{formatMoney(month.opening)}</span>
        </div>

        <GroupBlock month={month} group="income" />
        <TotalLine label="Total ingresos del mes" value={income} />
        <TotalLine
          label="Plata del mes"
          hint="saldo al empezar + ingresos"
          value={month.opening + income}
          strong
        />

        <div className="mt-3" />
        {SURE_GROUPS.map((group) => (
          <GroupBlock key={group} month={month} group={group} />
        ))}
        <TotalLine label="Total gastos seguros" hint="fijos, cuotas y tarjeta" value={sure} />

        <p className="mt-3 text-[10px] text-muted-foreground">
          Lo que sigue puede cambiar: depende de ti o de otros, no tiene un monto o una fecha fijos.
        </p>
        {POSSIBLE_GROUPS.map((group) => (
          <GroupBlock key={group} month={month} group={group} />
        ))}
        <TotalLine label="Total posibles" hint="familia, plan y gasto variable" value={possible} />
        <TotalLine label="Total gastos con lo posible" value={sure + possible} />
        <TotalLine label="Saldo al cierre" value={month.closing} strong />
      </div>

      <div>
        <MinimumPath month={month} nextIncome={nextIncome} />
      </div>
    </div>
  );
}

/** Ícono con la explicación del mínimo del mes, para el encabezado de la tabla. */
export function MinimumHint() {
  return (
    <span className="group relative inline-flex items-center gap-1">
      Mínimo del mes
      <button
        type="button"
        aria-label="Qué es el mínimo del mes"
        className="text-muted-foreground hover:text-foreground focus:text-foreground focus:outline-none"
        onClick={(event) => event.stopPropagation()}
      >
        <Info className="h-3 w-3" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute right-0 top-full z-20 mt-1 w-64 rounded border border-border-strong bg-card p-2.5 text-left text-[11px] font-normal normal-case leading-relaxed tracking-normal text-foreground opacity-0 shadow-[0_8px_20px_-12px_rgba(0,0,0,0.8)] transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        El saldo más bajo que tendrás ese mes, contando día a día. Casi siempre cae justo antes del
        sueldo: el arriendo, las cuotas y el gasto del día a día salen antes de que entre la plata.
        Aunque el mes cierre bien, si el mínimo es negativo ese día te faltaría plata. Abre el mes
        para ver cómo se llega a él.
      </span>
    </span>
  );
}
