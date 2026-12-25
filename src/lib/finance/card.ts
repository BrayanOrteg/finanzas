import { buildSchedule, type AmortizationInput } from "@/lib/finance/amortization";
import type { Debt } from "@/lib/types";
import { addMonthsToKey, clampDayOfMonth } from "@/lib/finance/dates";

export type CardScheduleRow = {
  index: number;
  statementDate: string;
  paymentDate: string;
  amount: number;
};

/**
 * Fecha de corte a la que entra una compra.
 * Si compras el mismo día del corte, entra en ese corte.
 */
export function nextStatementDate(purchaseDate: string, statementDay: number): string {
  const month = purchaseDate.slice(0, 7);
  const candidate = clampDayOfMonth(`${month}-01`, statementDay);
  if (candidate >= purchaseDate) return candidate;
  return clampDayOfMonth(`${addMonthsToKey(month, 1)}-01`, statementDay);
}

/**
 * Fecha límite de pago de un corte: el primer día de pago posterior al corte.
 * Ej. corte 14 y pago 4 => paga el 4 del mes siguiente.
 */
export function paymentDateForStatement(statementDate: string, paymentDay: number): string {
  const month = statementDate.slice(0, 7);
  const candidate = clampDayOfMonth(`${month}-01`, paymentDay);
  if (candidate > statementDate) return candidate;
  return clampDayOfMonth(`${addMonthsToKey(month, 1)}-01`, paymentDay);
}

/** Corte y pago de la tarjeta donde vive una deuda. */
export type CardCycle = { statementDay: number | null; paymentDay: number | null };

/**
 * Entrada del cronograma de una deuda guardada. La usan las métricas, la tabla
 * de amortización, el formulario y la migración de fechas, para que todos vean
 * las mismas cuotas. En tarjetas la primera cuota nace del ciclo real (compra →
 * corte → pago), salvo que la deuda tenga una fecha de primera cuota puesta.
 */
export function scheduleInputFor(
  debt: Pick<
    Debt,
    | "principal"
    | "annual_rate_ea"
    | "term_months"
    | "monthly_payment"
    | "extra_payment"
    | "start_date"
    | "payment_day"
    | "first_payment_date"
  >,
  card?: CardCycle | null,
): AmortizationInput {
  let firstPaymentDate = debt.first_payment_date ?? null;
  if (!firstPaymentDate && card?.statementDay && card?.paymentDay) {
    firstPaymentDate = paymentDateForStatement(
      nextStatementDate(debt.start_date, card.statementDay),
      card.paymentDay,
    );
  }
  return {
    principal: debt.principal,
    annualRateEa: debt.annual_rate_ea,
    termMonths: debt.term_months,
    monthlyPayment: debt.monthly_payment,
    extraPayment: debt.extra_payment,
    startDate: debt.start_date,
    paymentDay: card?.paymentDay ?? debt.payment_day,
    firstPaymentDate,
  };
}

/** Tasa por defecto de una deuda nueva en la app. */
export const DEFAULT_DEBT_RATE_EA = 27.9;

/**
 * Tasa con la que se financia una compra con tarjeta: a una sola cuota no se le
 * cobra interés (es el pago de la tarjeta, no un crédito). Es la MISMA regla que
 * usa el formulario al crear la deuda de la compra, para que el plan de compras
 * simule lo que después se va a deber.
 */
export function purchaseRateEa(installments: number): number {
  return Math.max(1, installments) === 1 ? 0 : DEFAULT_DEBT_RATE_EA;
}

/**
 * Plan de pagos de una compra con tarjeta: fechas del ciclo real (compra → corte
 * → pago) y cuotas CON la tasa declarada. Antes repartía el monto sin intereses,
 * así que el plan prometía una cuota menor a la que el banco cobra.
 */
export function buildCardSchedule(input: {
  amount: number;
  purchaseDate: string;
  statementDay: number;
  paymentDay: number;
  installments: number;
  annualRateEa?: number;
}): CardScheduleRow[] {
  const amount = Math.max(0, Math.round(input.amount));
  const installments = Math.max(1, Math.min(60, Math.floor(input.installments || 1)));
  if (amount === 0) return [];

  const firstStatement = nextStatementDate(input.purchaseDate, input.statementDay);
  const firstPayment = paymentDateForStatement(firstStatement, input.paymentDay);
  const schedule = buildSchedule({
    principal: amount,
    annualRateEa: input.annualRateEa ?? 0,
    termMonths: installments,
    startDate: input.purchaseDate,
    paymentDay: input.paymentDay,
    firstPaymentDate: firstPayment,
  });

  return schedule.rows.map((row, index) => ({
    index: row.n,
    statementDate: clampDayOfMonth(
      `${addMonthsToKey(firstStatement.slice(0, 7), index)}-01`,
      input.statementDay,
    ),
    paymentDate: row.date,
    amount: row.payment,
  }));
}
