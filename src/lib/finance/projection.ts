/**
 * Motor de la proyección: recorre día a día los mismos eventos del calendario
 * (más el gasto variable, la familia, el plan y el saldo de tarjeta sin cuotas)
 * desde el saldo líquido de hoy, y agrupa el recorrido por mes. Todo es puro:
 * quien llama arma los eventos (ver `getProjectionData` en queries).
 */
import { buildCalendarTimeline, type CalendarEvent } from "./calendar";
import { addMonthsToKey, clampDayOfMonth, isoAddDays, monthLabel } from "./dates";

export type ProjectionGroup =
  | "income"
  | "fixed"
  | "debt"
  | "card"
  | "family"
  | "plan"
  | "variable"
  | "scenario";

export const PROJECTION_GROUPS: readonly ProjectionGroup[] = [
  "income",
  "fixed",
  "debt",
  "card",
  "family",
  "plan",
  "variable",
  "scenario",
];

/** Evento del calendario con su grupo. Monto con signo: + entra, − sale. */
export type ProjectionEvent = CalendarEvent & { group: ProjectionGroup };

export type ProjectionMonth = {
  /** "2027-01" */
  month: string;
  /** "ene 27" */
  label: string;
  opening: number;
  closing: number;
  minBalance: number;
  minBalanceDate: string;
  /** Gasto variable del mes hasta el día del mínimo (incluido): explica cómo se llega a él. */
  variableUntilMin: number;
  byGroup: Record<ProjectionGroup, number>;
  /** Eventos del mes, sin los diarios del gasto variable (ese va en `byGroup`). */
  events: ProjectionEvent[];
  debtBalance: number;
};

export type ProjectionResult = {
  months: ProjectionMonth[];
  finalBalance: number;
  /** Día con el saldo más bajo del recorrido (hoy, si nunca baja). */
  tightest: { date: string; balance: number };
  /** Primer día con saldo negativo, o null. */
  firstNegative: string | null;
};

/* ------------------------------------------------------------------ */
/* Fechas                                                              */
/* ------------------------------------------------------------------ */

export function daysInMonth(month: string): number {
  return Number(clampDayOfMonth(`${month}-01`, 31).slice(8, 10));
}

export function monthEnd(month: string): string {
  return clampDayOfMonth(`${month}-01`, 31);
}

/** Días entre dos fechas ISO, contando las dos puntas. */
export function daysInclusive(from: string, to: string): number {
  if (to < from) return 0;
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** Meses ("YYYY-MM") que toca el rango, en orden. */
export function monthsOfRange(from: string, to: string): string[] {
  const out: string[] = [];
  const last = to.slice(0, 7);
  for (let month = from.slice(0, 7); month <= last && out.length < 600; month = addMonthsToKey(month, 1)) {
    out.push(month);
  }
  return out;
}

/** Reparte un total en `parts` montos enteros que suman exactamente el total. */
export function spread(total: number, parts: number): number[] {
  if (parts <= 0) return [];
  const base = Math.trunc(total / parts);
  const out = new Array<number>(parts).fill(base);
  out[parts - 1] += total - base * parts;
  return out;
}

/* ------------------------------------------------------------------ */
/* Eventos del calendario → grupos                                     */
/* ------------------------------------------------------------------ */

/**
 * Grupo de un evento del calendario, o null si la proyección lo descarta: la
 * tarjeta, el plan y la familia valen 0 en el calendario (son recordatorios) y la
 * proyección arma los suyos con monto.
 */
export function groupForCalendarEvent(event: CalendarEvent): ProjectionGroup | null {
  if (event.informational || event.amount === 0) return null;
  switch (event.kind) {
    case "salary":
    case "prima":
    case "income":
      return "income";
    case "expense":
      return "fixed";
    case "debt":
      return "debt";
    default:
      return null;
  }
}

export function toProjectionEvents(events: CalendarEvent[]): ProjectionEvent[] {
  const out: ProjectionEvent[] = [];
  for (const event of events) {
    const group = groupForCalendarEvent(event);
    if (group) out.push({ ...event, group });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Gasto variable                                                      */
/* ------------------------------------------------------------------ */

export type VariableCategory = {
  /** 0 = sin categoría. */
  id: number;
  name: string;
  color: string;
  /** Centavos por día en el periodo observado (puede tener decimales). */
  dailyRate: number;
  /** Lo ya gastado en el mes en curso. */
  spentThisMonth: number;
};

export type VariableSpending = {
  /** Días del periodo observado (0 = sin historia). */
  windowDays: number;
  windowStart: string | null;
  categories: VariableCategory[];
  /**
   * Compras con tarjeta que ya son deudas a cuotas: sus cuotas salen en el grupo
   * de cuotas, así que ya se restaron de cada categoría (repartidas dentro de su
   * tarjeta y mes) para no cobrarlas dos veces. Aquí solo para mostrarlo.
   */
  installments: { windowTotal: number; thisMonth: number };
};

export type VariableAdjustments = {
  /** % sobre el promedio de todas las categorías sin ajuste propio. */
  globalPct: number;
  /** Monto mensual que reemplaza el promedio de esa categoría. */
  byCategory: Array<{ categoryId: number; monthly: number }>;
};

export const NO_ADJUSTMENTS: VariableAdjustments = { globalPct: 0, byCategory: [] };

/** Monto mensual de una categoría con su ajuste. */
export function categoryMonthly(
  category: Pick<VariableCategory, "id" | "dailyRate">,
  adjustments: VariableAdjustments,
  days: number,
): number {
  const override = adjustments.byCategory.find((item) => item.categoryId === category.id);
  if (override) return Math.max(0, Math.round(override.monthly));
  return Math.max(0, Math.round(category.dailyRate * days * (1 + adjustments.globalPct / 100)));
}

/** Gasto variable de un mes completo. */
export function variableForMonth(
  spending: VariableSpending,
  adjustments: VariableAdjustments,
  month: string,
): number {
  const days = daysInMonth(month);
  return spending.categories.reduce(
    (sum, category) => sum + categoryMonthly(category, adjustments, days),
    0,
  );
}

/**
 * Lo que falta del variable en el mes en curso: por categoría, el mes menos lo ya
 * gastado, sin bajar de 0 (gastar de más en una no baja lo que falta de otra).
 */
export function variableRemainingThisMonth(
  spending: VariableSpending,
  adjustments: VariableAdjustments,
  month: string,
): number {
  const days = daysInMonth(month);
  return spending.categories.reduce(
    (sum, category) =>
      sum + Math.max(0, categoryMonthly(category, adjustments, days) - category.spentThisMonth),
    0,
  );
}

/**
 * Un evento por día con el gasto variable de ese día. El mes de `today` reparte
 * solo lo que falta entre los días que quedan; los demás, el mes entero entre
 * todos sus días.
 */
export function variableEvents(input: {
  spending: VariableSpending;
  adjustments: VariableAdjustments;
  from: string;
  to: string;
  today: string;
}): ProjectionEvent[] {
  const events: ProjectionEvent[] = [];
  const currentMonth = input.today.slice(0, 7);
  for (const month of monthsOfRange(input.from, input.to)) {
    const first = month === input.from.slice(0, 7) ? input.from : `${month}-01`;
    const last = month === input.to.slice(0, 7) ? input.to : monthEnd(month);
    let total: number;
    let days: number;
    if (month === currentMonth) {
      total = variableRemainingThisMonth(input.spending, input.adjustments, month);
      days = daysInclusive(first, monthEnd(month));
    } else {
      total = variableForMonth(input.spending, input.adjustments, month);
      days = daysInMonth(month);
    }
    if (total <= 0 || days <= 0) continue;
    // `first` es el primer día que se reparte (mañana o el 1 del mes).
    const amounts = spread(total, days);
    const count = daysInclusive(first, last);
    for (let index = 0; index < count; index += 1) {
      const amount = amounts[index] ?? 0;
      if (amount <= 0) continue;
      const date = isoAddDays(first, index);
      events.push({
        id: `variable-${date}`,
        date,
        kind: "expense",
        label: "Gasto variable",
        amount: -amount,
        informational: false,
        group: "variable",
      });
    }
  }
  return events;
}

/* ------------------------------------------------------------------ */
/* Deuda                                                               */
/* ------------------------------------------------------------------ */

export type DebtLine = {
  id: string;
  name: string;
  /** Tu parte del saldo hoy. */
  balanceToday: number;
  /** Fracción tuya del cronograma (0–1). */
  fraction: number;
  /**
   * Cronograma: saldo después de cada cuota y lo que baja en ella (capital más
   * abono). Vacío = el saldo no cambia.
   */
  rows: Array<{ date: string; balance: number; principal: number }>;
  /** Para un saldo sin cronograma: deja de contar después de esta fecha. */
  until?: string | null;
  /**
   * Deuda que todavía no existe (escenario): 0 antes de esta fecha y desde ahí
   * el saldo del cronograma × fracción.
   */
  since?: string | null;
};

/** Saldo del cronograma a una fecha: el de la última cuota hasta ese día. */
function scheduledBalance(rows: DebtLine["rows"], date: string): number {
  let balance = rows.length ? rows[0].balance + rows[0].principal : 0;
  for (const row of rows) {
    if (row.date > date) break;
    balance = row.balance;
  }
  return balance;
}

/**
 * Tu deuda al cierre de cada mes. Parte del saldo real de hoy y le resta lo que
 * el cronograma amortiza desde hoy hasta ese día (tu fracción), así un
 * adelanto o un atraso de hoy se mantiene en toda la línea.
 */
export function debtBalanceByMonth(
  lines: DebtLine[],
  months: string[],
  today: string,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const month of months) {
    const end = monthEnd(month);
    let total = 0;
    for (const line of lines) {
      if (line.since) {
        if (end >= line.since) total += Math.round(scheduledBalance(line.rows, end) * line.fraction);
        continue;
      }
      if (line.rows.length === 0) {
        if (!line.until || end < line.until) total += line.balanceToday;
        continue;
      }
      const amortized =
        (scheduledBalance(line.rows, today) - scheduledBalance(line.rows, end)) * line.fraction;
      total += Math.max(0, Math.round(line.balanceToday - amortized));
    }
    out.set(month, total);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Recorrido                                                           */
/* ------------------------------------------------------------------ */

function emptyGroups(): Record<ProjectionGroup, number> {
  return Object.fromEntries(PROJECTION_GROUPS.map((group) => [group, 0])) as Record<
    ProjectionGroup,
    number
  >;
}

export function buildCashflowProjection(input: {
  liquid: number;
  /** Primer día del recorrido (mañana). */
  from: string;
  to: string;
  events: ProjectionEvent[];
  debtBalanceByMonth: Map<string, number>;
}): ProjectionResult {
  const timeline = buildCalendarTimeline({
    from: input.from,
    to: input.to,
    startBalance: input.liquid,
    events: input.events,
    nextSalaryDate: null,
  });

  const months: ProjectionMonth[] = monthsOfRange(input.from, input.to).map((month) => ({
    month,
    label: monthLabel(month, true),
    opening: 0,
    closing: 0,
    minBalance: 0,
    minBalanceDate: month === input.from.slice(0, 7) ? input.from : `${month}-01`,
    variableUntilMin: 0,
    byGroup: emptyGroups(),
    events: [],
    debtBalance: input.debtBalanceByMonth.get(month) ?? 0,
  }));

  let balance = input.liquid;
  let tightest = { date: isoAddDays(input.from, -1), balance: input.liquid };
  let firstNegative: string | null = null;
  let dayCursor = 0;

  // Solo hay días con eventos: entre ellos el saldo no cambia, así que un mes
  // sin eventos abre y cierra con el saldo anterior.
  for (const row of months) {
    row.opening = balance;
    row.minBalance = balance;
    while (dayCursor < timeline.days.length && timeline.days[dayCursor].date.slice(0, 7) === row.month) {
      const day = timeline.days[dayCursor];
      dayCursor += 1;
      balance = day.balance;
      for (const event of day.events as ProjectionEvent[]) {
        if (event.informational) continue;
        row.byGroup[event.group] += event.amount;
        if (event.group !== "variable") row.events.push(event);
      }
      if (balance < row.minBalance) {
        row.minBalance = balance;
        row.minBalanceDate = day.date;
        row.variableUntilMin = row.byGroup.variable;
      }
      if (balance < tightest.balance) tightest = { date: day.date, balance };
      if (balance < 0 && firstNegative === null) firstNegative = day.date;
    }
    row.closing = balance;
  }

  return {
    months,
    finalBalance: balance,
    tightest,
    firstNegative,
  };
}
