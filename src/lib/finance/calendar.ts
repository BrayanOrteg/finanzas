import {
  addFrequency,
  addMonthsToKey,
  clampDayOfMonth,
  isoAddDays,
  todayISO,
} from "@/lib/finance/dates";
import { reserveDateInRange, reserveIsOpen } from "@/lib/finance/reserves";

export type CalendarEventKind =
  | "salary"
  | "prima"
  | "income"
  | "expense"
  | "debt"
  | "card"
  | "wishlist"
  | "family"
  | "transfer";

export type CalendarEvent = {
  id: string;
  date: string;
  kind: CalendarEventKind;
  label: string;
  /** Firmado: ingreso positivo, gasto negativo. 0 = recordatorio informativo. */
  amount: number;
  informational: boolean;
  /** Plata ya apartada: pesa desde hoy, no es un pago con fecha. */
  reserved?: boolean;
  meta?: string;
};

export type CalendarDay = {
  date: string;
  events: CalendarEvent[];
  net: number;
  balance: number;
};

/** Evento simplificado para proyectar el saldo a una fecha. */
export type CashflowEvent = {
  id: string;
  date: string;
  amount: number;
  label: string;
};

export type CalendarTimeline = {
  days: CalendarDay[];
  startBalance: number;
  endBalance: number;
  minBalance: number;
  minBalanceDate: string | null;
  nextSalaryDate: string | null;
  /** Saldo mínimo antes de que llegue el próximo pago. */
  availableUntilSalary: number;
  /** Suma de obligaciones (solo salidas) antes del próximo pago. */
  pendingUntilSalary: number;
};

export type RecurringLike = {
  id: number;
  name: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  interval_count: number;
  day_of_month: number | null;
  start_date: string;
  end_date: string | null;
  next_run: string;
  /** Ocurrencia marcada con "Ya pagué": no se cuenta. */
  skipped_on?: string | null;
  /** Pausa por fechas (ver `isPausedOn`). */
  paused_from?: string | null;
  paused_until?: string | null;
  /** 0 = en pausa sin fecha de fin. */
  active?: number;
  /** 1 = se aparta en vez de descontarse (ver finance/reserves). */
  reserve?: number;
  /** Regla del sueldo que gestiona la app. */
  managed?: "salary" | "salary_2" | null;
};

export type DebtLike = {
  id: number;
  name: string;
  payment_day: number | null;
  start_date: string;
  payment: number;
  currentBalance: number;
  payoffDate: string | null;
  annual_rate_ea: number;
  /** Cronograma real (incluye el ciclo de la tarjeta si aplica). */
  schedule?: { rows: Array<{ date: string; payment: number }> };
  /** Partes asignadas a otras personas. */
  shares?: Array<{ share_pct: number | null; share_amount: number | null }>;
  /** Fechas de cuota pagadas y la fracción de cada una que salió de tu bolsillo. */
  paidDates?: readonly string[];
  /** Lo mismo que `paidDates`, pero con la fracción (0–1) de cada cuota. */
  paidFractions?: ReadonlyMap<string, number>;
};

export type WishlistLike = {
  id: number;
  name: string;
  amount: number;
  target_date: string | null;
  payment_method: "cash" | "credit_card";
  installments: number;
};

export type FamilyLike = {
  id: number;
  member_name: string;
  amount: number;
  due_date: string | null;
};

export type CardLike = {
  id: number;
  name: string;
  statement_day: number | null;
  payment_day: number | null;
  credit_limit: number | null;
  balance: number;
};

function salaryDays(salaryDay: number | null, salaryDay2: number | null): number[] {
  return [...new Set([salaryDay, salaryDay2].filter((day): day is number => Boolean(day && day >= 1 && day <= 31)))].sort(
    (a, b) => a - b,
  );
}

/** Fechas mensuales (día fijo) dentro de un rango. */
export function monthlyDatesInRange(
  fromISO: string,
  toISO: string,
  day: number | null,
): string[] {
  if (!day || day < 1 || day > 31) return [];
  const out: string[] = [];
  let month = fromISO.slice(0, 7);
  const endMonth = toISO.slice(0, 7);
  let guard = 0;
  while (month <= endMonth && guard < 600) {
    const date = clampDayOfMonth(`${month}-01`, day);
    if (date >= fromISO && date <= toISO) out.push(date);
    month = addMonthsToKey(month, 1);
    guard += 1;
  }
  return out;
}

/** Fechas de salario (uno o dos pagos al mes) dentro de un rango. */
export function salaryDatesInRange(
  fromISO: string,
  toISO: string,
  salaryDay: number | null,
  salaryDay2: number | null,
): string[] {
  const days = salaryDays(salaryDay, salaryDay2);
  const out: string[] = [];
  for (const day of days) {
    out.push(...monthlyDatesInRange(fromISO, toISO, day));
  }
  return out.sort();
}

/** Próxima fecha de salario desde una fecha (incluyéndola). */
export function nextSalaryDate(
  fromISO: string,
  salaryDay: number | null,
  salaryDay2: number | null,
): string | null {
  const days = salaryDays(salaryDay, salaryDay2);
  if (!days.length) return null;
  let month = fromISO.slice(0, 7);
  for (let guard = 0; guard < 240; guard += 1) {
    for (const day of days) {
      const date = clampDayOfMonth(`${month}-01`, day);
      if (date >= fromISO) return date;
    }
    month = addMonthsToKey(month, 1);
  }
  return null;
}

/**
 * Ocurrencias de un recurrente dentro de un rango, partiendo de su próximo
 * vencimiento (next_run) para no repetir movimientos ya registrados.
 */
type RuleState = Pick<RecurringLike, "active" | "paused_from" | "paused_until">;

/**
 * ¿La regla está en pausa ese día? Sí si está inactiva, o si el día cae en su
 * rango de pausa (sin fecha de fin, el rango sigue abierto). Es la única forma
 * de leerlo: calendario, registro automático y la lista usan esta.
 */
export function isPausedOn(rule: RuleState, date: string): boolean {
  if (rule.active === 0) return true;
  if (!rule.paused_from || date < rule.paused_from) return false;
  return !rule.paused_until || date <= rule.paused_until;
}

export type RuleStatus = "active" | "paused" | "paused_range" | "ended";

/** Estado de una regla hoy, para mostrarlo. */
export function ruleStatus(
  rule: RuleState & Pick<RecurringLike, "next_run" | "end_date">,
  today: string,
): RuleStatus {
  if (rule.end_date && rule.next_run > rule.end_date) return "ended";
  if (rule.active === 0) return "paused";
  return isPausedOn(rule, today) ? "paused_range" : "active";
}

/** Una ocurrencia que no se cuenta: la marcada como pagada o una en pausa. */
export function isSkippedOn(
  rule: RuleState & Pick<RecurringLike, "skipped_on">,
  date: string,
): boolean {
  return date === rule.skipped_on || isPausedOn(rule, date);
}

export function recurringOccurrences(
  rule: RecurringLike,
  fromISO: string,
  toISO: string,
): string[] {
  if (!rule.next_run || rule.next_run > toISO) return [];
  const interval = Math.max(1, rule.interval_count || 1);
  const out: string[] = [];

  if (rule.frequency === "monthly") {
    const fallbackDay = Number(rule.next_run.slice(8, 10));
    const day = rule.day_of_month ?? fallbackDay;
    let month = rule.next_run.slice(0, 7);
    const endMonth = toISO.slice(0, 7);
    let guard = 0;
    while (month <= endMonth && guard < 600) {
      const date = clampDayOfMonth(`${month}-01`, day);
      if (date > toISO) break;
      if (
        date >= fromISO &&
        date >= rule.next_run &&
        date >= rule.start_date &&
        (!rule.end_date || date <= rule.end_date) &&
        !isSkippedOn(rule, date)
      ) {
        out.push(date);
      }
      month = addMonthsToKey(month, interval);
      guard += 1;
    }
    return out;
  }

  let cursor = rule.next_run;
  let guard = 0;
  while (cursor < fromISO && guard < 3000) {
    cursor = addFrequency(cursor, rule.frequency, interval);
    guard += 1;
  }
  while (cursor <= toISO && guard < 6000) {
    if (
      cursor >= rule.start_date &&
      (!rule.end_date || cursor <= rule.end_date) &&
      !isSkippedOn(rule, cursor)
    ) {
      out.push(cursor);
    }
    cursor = addFrequency(cursor, rule.frequency, interval);
    guard += 1;
  }
  return out;
}

/**
 * Pagos de una deuda dentro de un rango, con el monto real de cada cuota.
 * El monto del cronograma ya incluye el abono extra y ajusta el último mes.
 */
/**
 * Fracción de la cuota que te corresponde: se descuenta lo asignado a otras
 * personas (porcentaje o monto sobre el total del cronograma).
 */
export function debtUserFraction(debt: {
  shares?: Array<{ share_pct: number | null; share_amount: number | null }>;
  schedule?: { rows: Array<{ payment: number }> };
}): number {
  const shares = debt.shares ?? [];
  if (shares.length === 0) return 1;
  const totalToPay =
    debt.schedule?.rows.reduce((sum, row) => sum + row.payment, 0) ?? 0;
  let assigned = 0;
  for (const share of shares) {
    if (share.share_pct != null && share.share_pct > 0) {
      assigned += share.share_pct / 100;
    } else if (share.share_amount != null && share.share_amount > 0 && totalToPay > 0) {
      assigned += share.share_amount / totalToPay;
    }
  }
  return Math.min(1, Math.max(0, 1 - assigned));
}

export function debtPaymentsInRange(
  debt: DebtLike,
  fromISO: string,
  toISO: string,
): Array<{ date: string; amount: number }> {
  if (debt.currentBalance <= 0) return [];
  const last = debt.payoffDate && debt.payoffDate < toISO ? debt.payoffDate : toISO;
  if (last < fromISO) return [];

  // Si la deuda ya trae su cronograma (con el ciclo de la tarjeta), esas son
  // las fechas reales de cada cuota.
  const fraction = debtUserFraction(debt);
  const paidRows = debt.paidFractions ?? new Map<string, number>();
  const paid = new Set(debt.paidDates ?? []);
  if (debt.schedule?.rows.length) {
    return debt.schedule.rows
      .filter((row) => row.date >= fromISO && row.date <= last)
      .map((row) => {
        // Lo que todavía te toca de esa fila: tu fracción menos lo ya pagado.
        // Si adelantaste la parte de otra persona, no queda nada por cobrar.
        const mine = Math.round(row.payment * fraction);
        const already = Math.round(row.payment * (paidRows.get(row.date) ?? (paid.has(row.date) ? 1 : 0)));
        return { date: row.date, amount: Math.max(0, mine - already) };
      })
      .filter((row) => row.amount > 0);
  }

  const day = debt.payment_day ?? Number(debt.start_date.slice(8, 10));

  const out: Array<{ date: string; amount: number }> = [];
  let month = fromISO.slice(0, 7);
  const endMonth = last.slice(0, 7);
  let guard = 0;
  while (month <= endMonth && guard < 600) {
    const date = clampDayOfMonth(`${month}-01`, day);
    const amount = Math.round(debt.payment * fraction);
    if (
      date >= fromISO &&
      date <= last &&
      date >= debt.start_date &&
      amount > 0 &&
      !paid.has(date)
    ) {
      out.push({ date, amount });
    }
    month = addMonthsToKey(month, 1);
    guard += 1;
  }
  return out;
}

export function buildCalendarEvents(input: {
  from: string;
  to: string;
  /** Hoy, para saber qué apartados están abiertos. */
  today?: string;
  salaryDay: number | null;
  salaryDay2: number | null;
  monthlyIncome: number;
  /**
   * Generar el sueldo desde los ajustes. Solo mientras no exista la regla
   * gestionada: con ella, el sueldo ya viene en `recurring`.
   */
  virtualSalary: boolean;
  recurring: RecurringLike[];
  debts: DebtLike[];
  /** Pagos de prima de servicios dentro del rango (ver finance/benefits). */
  prima?: Array<{ date: string; amount: number; label: string }>;
  wishlist?: WishlistLike[];
  family?: FamilyLike[];
  cards?: CardLike[];
}): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const days = salaryDays(input.salaryDay, input.salaryDay2);

  if (input.virtualSalary && input.monthlyIncome > 0 && days.length > 0) {
    const perPayment = Math.floor(input.monthlyIncome / days.length);
    for (const date of salaryDatesInRange(input.from, input.to, input.salaryDay, input.salaryDay2)) {
      events.push({
        id: `salary-${date}`,
        date,
        kind: "salary",
        label: "Salario",
        amount: perPayment,
        informational: false,
        meta: days.length > 1 ? "Pago de nómina" : "Ingreso mensual",
      });
    }
  }

  // La prima es ingreso real pero llega 2 veces al año: si el plan de compras o
  // el calendario no la ven, la proyección de esos meses sale corta.
  for (const payment of input.prima ?? []) {
    events.push({
      id: `prima-${payment.date}-${payment.label}`,
      date: payment.date,
      kind: "prima",
      label: payment.label,
      amount: payment.amount,
      informational: false,
      meta: "Prima de servicios",
    });
  }

  const today = input.today ?? todayISO();
  for (const rule of input.recurring) {
    if (rule.reserve) {
      const date = reserveDateInRange(rule, input.from, input.to, today);
      if (date) {
        events.push({
          id: `reserve-${rule.id}-${date}`,
          date,
          kind: "expense",
          label: `${reserveIsOpen(rule, today) ? "Apartado" : "Se aparta"}: ${rule.name}`,
          amount: -rule.amount,
          informational: false,
          reserved: reserveIsOpen(rule, today),
          meta: "Sigue en tu cuenta hasta que lo uses",
        });
      }
      continue;
    }
    for (const date of recurringOccurrences(rule, input.from, input.to)) {
      const sign = rule.type === "income" ? 1 : rule.type === "expense" ? -1 : 0;
      events.push({
        id: `rule-${rule.id}-${date}`,
        date,
        kind: rule.managed ? "salary" : rule.type,
        label: rule.name,
        amount: sign * rule.amount,
        informational: rule.type === "transfer",
        meta: rule.managed
          ? "Pago de nómina"
          : rule.type === "transfer"
            ? "Transferencia"
            : undefined,
      });
    }
  }

  for (const debt of input.debts) {
    for (const payment of debtPaymentsInRange(debt, input.from, input.to)) {
      events.push({
        id: `debt-${debt.id}-${payment.date}`,
        date: payment.date,
        kind: "debt",
        label: `Cuota ${debt.name}`,
        amount: -payment.amount,
        informational: false,
        meta: `${debt.annual_rate_ea.toFixed(1)}% EA`,
      });
    }
  }

  for (const card of input.cards ?? []) {
    if (!card.payment_day || card.balance >= 0) continue;
    for (const date of monthlyDatesInRange(input.from, input.to, card.payment_day)) {
      events.push({
        id: `card-${card.id}-${date}`,
        date,
        kind: "card",
        label: `Pago tarjeta ${card.name}`,
        amount: 0,
        informational: true,
        meta: "Recordatorio · registra el pago como transferencia",
      });
    }
  }

  for (const item of input.wishlist ?? []) {
    if (!item.target_date || item.target_date < input.from || item.target_date > input.to) {
      continue;
    }
    events.push({
      id: `wish-${item.id}`,
      date: item.target_date,
      kind: "wishlist",
      label: item.name,
      amount: 0,
      informational: true,
      meta:
        item.payment_method === "credit_card"
          ? `Tarjeta · ${item.installments} cuota${item.installments === 1 ? "" : "s"}`
          : "Efectivo/débito",
    });
  }

  for (const entry of input.family ?? []) {
    if (!entry.due_date || entry.due_date < input.from || entry.due_date > input.to) {
      continue;
    }
    events.push({
      id: `family-${entry.id}`,
      date: entry.due_date,
      kind: "family",
      label: `Debo a ${entry.member_name}`,
      amount: 0,
      informational: true,
      meta: "Pago familiar",
    });
  }

  return events.sort(
    (a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label),
  );
}

export function buildCalendarTimeline(input: {
  from: string;
  to: string;
  startBalance: number;
  events: CalendarEvent[];
  nextSalaryDate: string | null;
}): CalendarTimeline {
  const byDate = new Map<string, CalendarEvent[]>();
  for (const event of input.events) {
    if (event.date < input.from || event.date > input.to) continue;
    const list = byDate.get(event.date) ?? [];
    list.push(event);
    byDate.set(event.date, list);
  }

  const dates = [...byDate.keys()].sort();
  let balance = input.startBalance;
  let minBalance = balance;
  let minBalanceDate: string | null = null;
  const days: CalendarDay[] = [];

  for (const date of dates) {
    const events = byDate.get(date)!;
    const net = events.reduce(
      (sum, event) => sum + (event.informational ? 0 : event.amount),
      0,
    );
    balance += net;
    if (balance < minBalance) {
      minBalance = balance;
      minBalanceDate = date;
    }
    days.push({ date, events, net, balance });
  }

  const salaryDate = input.nextSalaryDate;
  const beforeSalary = salaryDate
    ? days.filter((day) => day.date < salaryDate)
    : days;
  const minBeforeSalary = beforeSalary.length
    ? Math.min(input.startBalance, ...beforeSalary.map((day) => day.balance))
    : input.startBalance;
  const pendingUntilSalary = salaryDate
    ? input.events
        .filter(
          (event) =>
            !event.informational &&
            event.amount < 0 &&
            event.date >= input.from &&
            event.date < salaryDate,
        )
        .reduce((sum, event) => sum + Math.abs(event.amount), 0)
    : 0;

  return {
    days,
    startBalance: input.startBalance,
    endBalance: balance,
    minBalance,
    minBalanceDate,
    nextSalaryDate: salaryDate,
    availableUntilSalary: minBeforeSalary,
    pendingUntilSalary,
  };
}

/** Rango de dos meses hacia adelante (mes actual + siguiente). */
export function flowRange(fromISO: string): { from: string; to: string } {
  const from = isoAddDays(fromISO, 1);
  const month = from.slice(0, 7);
  const lastMonth = addMonthsToKey(month, 1);
  const lastDay = clampDayOfMonth(`${lastMonth}-01`, 31);
  return { from, to: lastDay };
}
