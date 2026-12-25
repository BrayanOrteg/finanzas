import { addMonthsISO, addMonthsToKey, clampDayOfMonth, todayISO } from "./dates";

export type AmortizationInput = {
  principal: number; // centavos
  annualRateEa: number; // porcentaje, ej. 24.5
  termMonths: number;
  monthlyPayment?: number | null;
  extraPayment?: number;
  startDate?: string;
  /** Día del mes en que caen las cuotas. Sin él, el de la primera cuota. */
  paymentDay?: number | null;
  /**
   * Primera fecha de pago ya calculada (por ejemplo el ciclo de una tarjeta:
   * compra → corte → pago). Manda solo en la primera cuota: desde la segunda,
   * `paymentDay`.
   */
  firstPaymentDate?: string | null;
};

/**
 * Fecha de la primera cuota: la del ciclo de tarjeta si viene, si no el primer
 * día de pago posterior al inicio, si no un mes después.
 */
export function firstPaymentDateOf(input: AmortizationInput): string {
  const startDate = input.startDate ?? todayISO();
  return (
    input.firstPaymentDate ??
    (input.paymentDay ? nextMonthlyDate(startDate, input.paymentDay) : addMonthsISO(startDate, 1))
  );
}

/**
 * Fecha de la cuota `n` (desde 1). La primera es `first`; las demás caen en
 * `paymentDay` de cada mes, recortado al último día si el mes es corto. Se
 * cuenta por mes y no desde la fecha anterior: un 28 de febrero no arrastra el
 * 28 a marzo.
 */
export function scheduleDate(first: string, paymentDay: number | null | undefined, n: number): string {
  if (n <= 1) return first;
  const day = paymentDay || Number(first.slice(8, 10));
  return clampDayOfMonth(`${addMonthsToKey(first.slice(0, 7), n - 1)}-01`, day);
}

/** Primer día `day` estrictamente posterior a `iso`. */
function nextMonthlyDate(iso: string, day: number): string {
  const candidate = clampDayOfMonth(iso, day);
  if (candidate > iso) return candidate;
  return clampDayOfMonth(addMonthsISO(iso, 1), day);
}

export type AmortizationRow = {
  n: number;
  date: string;
  payment: number;
  interest: number;
  principal: number;
  extra: number;
  balance: number;
};

export type AmortizationResult = {
  rows: AmortizationRow[];
  monthlyPayment: number;
  standardPayment: number;
  totalInterest: number;
  totalPaid: number;
  months: number;
  payoffDate: string | null;
  warning: string | null;
};

/** Tasa efectiva anual (EA %) a tasa mensual equivalente. */
export function eaToMonthlyRate(annualRateEa: number): number {
  if (!Number.isFinite(annualRateEa) || annualRateEa <= 0) return 0;
  return Math.pow(1 + annualRateEa / 100, 1 / 12) - 1;
}

/** Cuota fija de un crédito (sistema francés). */
export function standardPayment(
  principal: number,
  annualRateEa: number,
  termMonths: number,
): number {
  if (principal <= 0) return 0;
  const months = Math.max(1, Math.round(termMonths));
  const i = eaToMonthlyRate(annualRateEa);
  if (i === 0) return Math.ceil(principal / months);
  return Math.ceil((principal * i) / (1 - Math.pow(1 + i, -months)));
}

export function buildSchedule(input: AmortizationInput): AmortizationResult {
  const principal = Math.max(0, Math.round(input.principal));
  const startDate = input.startDate ?? todayISO();
  const standard = standardPayment(principal, input.annualRateEa, input.termMonths);
  const configured = input.monthlyPayment && input.monthlyPayment > 0 ? input.monthlyPayment : standard;
  const payment = Math.max(1, Math.round(configured));
  const extraPayment = Math.max(0, Math.round(input.extraPayment ?? 0));
  const i = eaToMonthlyRate(input.annualRateEa);

  const firstPaymentDate = firstPaymentDateOf({ ...input, startDate });

  const rows: AmortizationRow[] = [];
  let balance = principal;
  let totalInterest = 0;
  let totalPaid = 0;
  let warning: string | null = null;

  if (principal === 0) {
    return {
      rows: [],
      monthlyPayment: payment,
      standardPayment: standard,
      totalInterest: 0,
      totalPaid: 0,
      months: 0,
      payoffDate: null,
      warning: null,
    };
  }

  for (let n = 1; n <= 720 && balance > 0; n += 1) {
    const interest = Math.round(balance * i);
    let principalPart = payment - interest;

    if (principalPart <= 0) {
      warning =
        "La cuota no cubre los intereses: con este pago la deuda nunca termina. Aumenta la cuota o reduce la tasa.";
      break;
    }

    if (principalPart > balance) principalPart = balance;
    const extra = Math.min(extraPayment, Math.max(0, balance - principalPart));
    const cashPayment = principalPart + interest + extra;

    balance = balance - principalPart - extra;
    totalInterest += interest;
    totalPaid += cashPayment;

    rows.push({
      n,
      date: scheduleDate(firstPaymentDate, input.paymentDay, n),
      payment: cashPayment,
      interest,
      principal: principalPart,
      extra,
      balance,
    });

    if (n === 720 && balance > 0) {
      warning = "El plazo supera 60 años con la cuota actual. Revisa los datos.";
    }
  }

  return {
    rows,
    monthlyPayment: payment,
    standardPayment: standard,
    totalInterest,
    totalPaid,
    months: rows.length,
    payoffDate: rows.length ? rows[rows.length - 1].date : null,
    warning,
  };
}

/**
 * Saldo pendiente de un cronograma a una fecha.
 * `paid`: cuotas que ya pagaste, con la fracción de la cuota que salió de tu
 * bolsillo (1 = la cuota completa, 0.5 = tu mitad de una deuda compartida). El
 * saldo baja solo por esa fracción: la parte de otra persona sigue debiéndose
 * hasta que alguien la pague. El recorrido se detiene en la primera cuota sin
 * pagar del futuro: la amortización es secuencial, no se puede consumir la
 * fila 7 sin haber consumido la 6.
 */
export function currentBalanceFromSchedule(
  schedule: AmortizationResult,
  asOf = todayISO(),
  initialPrincipal = 0,
  paid?: ReadonlyMap<string, number>,
): number {
  // Sin cronograma puede ser capital 0 o una cuota que no cubre intereses.
  // En el segundo caso el saldo sigue siendo el capital inicial.
  if (!schedule.rows.length) return Math.max(0, initialPrincipal);
  let balance = schedule.rows[0].balance + schedule.rows[0].principal + schedule.rows[0].extra;
  for (const row of schedule.rows) {
    // Una cuota vencida cuenta entera; una futura, solo lo que ya pagaste de ella.
    const fraction = row.date <= asOf ? 1 : (paid?.get(row.date) ?? 0);
    if (fraction <= 0) break;
    if (fraction >= 1) balance = row.balance;
    else balance -= Math.round((row.principal + row.extra) * fraction);
    // Pagar una parte deja la fila a medias: las siguientes siguen pendientes.
    if (fraction < 1) break;
  }
  return Math.max(0, balance);
}

export function elapsedMonths(startDate: string, asOf = todayISO()): number {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${asOf}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const months =
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  return Math.max(0, months + (end.getDate() >= start.getDate() ? 0 : -1));
}
