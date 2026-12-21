import { currentBalanceFromSchedule, type AmortizationResult } from "./amortization";
import { debtUserFraction } from "./calendar";

/**
 * Cómo pagó la persona:
 * - 'direct': la plata entró directo a la tarjeta.
 * - 'account': entró a una cuenta tuya; la tarjeta baja cuando tú la pagas.
 * - 'offset': cruce de cuentas, no entró plata; la tarjeta la pagas tú.
 * - 'prior': solo se anota, los saldos ya lo tienen incluido.
 */
export type ShareMethod = "direct" | "account" | "offset" | "prior";

type SharePart = { share_pct: number | null; share_amount: number | null };

export type SharePaymentLike = {
  amount: number;
  method: ShareMethod;
  due_date: string | null;
  card_transaction_id: number | null;
  batch_id: number | null;
};

/** ¿Este pago ya bajó el saldo de la tarjeta? */
export function paymentReachedCard(payment: SharePaymentLike): boolean {
  // Abonos viejos de "pagar todo el corte": esa plata ya la cuenta la marca de
  // la cuota (adelanto tuyo); sumarla aquí la restaría dos veces.
  if (payment.batch_id !== null) return false;
  if (payment.method === "direct" || payment.method === "prior") return true;
  return payment.card_transaction_id !== null;
}

/** Si la deuda no vive en una tarjeta (`card_id` null), todo abono la baja. */
function paymentLowersDebt(
  share: { card_id?: number | null },
  payment: SharePaymentLike,
): boolean {
  return share.card_id === null ? payment.batch_id === null : paymentReachedCard(payment);
}

/** Total (capital + intereses) que le toca a una parte. */
export function shareTotal(share: SharePart, obligation: number): number {
  if (share.share_amount !== null && share.share_amount !== undefined) {
    return Math.max(0, share.share_amount);
  }
  return Math.max(0, Math.round(((share.share_pct ?? 0) / 100) * obligation));
}

export function scheduleObligation(schedule: { rows: Array<{ payment: number }> }): number {
  return schedule.rows.reduce((sum, row) => sum + row.payment, 0);
}

/**
 * Lo que el banco ya cargó de una parte: su capital más los intereses de las
 * cuotas que ya pasaron. Esos intereses están en el saldo de la tarjeta y son de
 * esa persona; los futuros todavía no existen para el banco.
 */
export function shareCharged(
  total: number,
  principal: number,
  schedule: { rows: Array<{ date: string; payment: number; interest: number }> },
  asOf: string,
): number {
  const obligation = scheduleObligation(schedule);
  if (obligation <= 0) return total;
  const interest = schedule.rows
    .filter((row) => row.date <= asOf)
    .reduce((sum, row) => sum + row.interest, 0);
  return Math.min(total, Math.round((total * (principal + interest)) / obligation));
}

/**
 * Saldo de una deuda en el banco, separando lo tuyo de lo ajeno:
 * - Tu parte baja con el cronograma (cuota vencida o marcada como pagada).
 * - La parte de otra persona baja SOLO con plata que llegó a la tarjeta: un
 *   pago suyo o un adelanto tuyo. Que venza la cuota no significa que pagó.
 *   Incluye los intereses que el banco ya cobró y esa persona no ha pagado.
 */
export function splitDebtBalance(input: {
  schedule: AmortizationResult;
  principal: number;
  asOf: string;
  /** Lo que salió de tu bolsillo por cuota (0 = marca vieja sin monto). */
  paidAmounts: ReadonlyMap<string, number>;
  /** `card_id` null = la deuda no vive en una tarjeta: todo abono la baja. */
  shares: Array<SharePart & { card_id?: number | null; payments: SharePaymentLike[] }>;
}): { own: number; others: number } {
  const { schedule, principal, asOf, paidAmounts, shares } = input;
  const fraction = debtUserFraction({ shares, schedule });
  const ownPaid = new Map<string, number>();
  let advanced = 0;
  for (const row of schedule.rows) {
    const amount = paidAmounts.get(row.date);
    if (amount === undefined) continue;
    const ownRow = Math.round(row.payment * fraction);
    if (ownRow > 0) ownPaid.set(row.date, amount > 0 ? Math.min(1, amount / ownRow) : 1);
    // Hasta un peso de más es redondeo de tu mitad, no un adelanto.
    if (amount > ownRow + 100) advanced += amount - ownRow;
  }
  const own =
    fraction > 0
      ? Math.round(fraction * currentBalanceFromSchedule(schedule, asOf, principal, ownPaid))
      : 0;

  const obligation = scheduleObligation(schedule);
  const others = shares.reduce((sum, share) => {
    const total = shareTotal(share, obligation > 0 ? obligation : principal);
    const reached = share.payments
      .filter((payment) => paymentLowersDebt(share, payment))
      .reduce((acc, payment) => acc + payment.amount, 0);
    return sum + Math.max(0, shareCharged(total, principal, schedule, asOf) - reached);
  }, 0);
  return { own, others: Math.max(0, others - advanced) };
}

/**
 * Lo que falta por pagar de una cuota: tu parte (`mine`) y la cuota completa
 * que espera el banco (`all`). Descuenta tus pagos y la plata de otras personas
 * que ya llegó a la tarjeta para esa cuota. Una deuda 100 % ajena da cero: de
 * ahí no sale plata tuya.
 */
export function pendingForDueDate(
  debt: {
    schedule: { rows: Array<{ date: string; payment: number }> };
    paidFractions: ReadonlyMap<string, number>;
    shares: Array<SharePart & { card_id?: number | null; payments?: SharePaymentLike[] }>;
  },
  dueDate: string,
): { mine: number; all: number } {
  const row = debt.schedule.rows.find((item) => item.date === dueDate);
  const fraction = debtUserFraction(debt);
  if (!row || row.payment <= 0 || fraction <= 0) return { mine: 0, all: 0 };
  const own = Math.round(row.payment * fraction);
  const already = Math.round(row.payment * (debt.paidFractions.get(dueDate) ?? 0));
  const arrived = debt.shares.reduce(
    (sum, share) =>
      sum +
      (share.payments ?? [])
        .filter((payment) => payment.due_date === dueDate && paymentLowersDebt(share, payment))
        .reduce((acc, payment) => acc + payment.amount, 0),
    0,
  );
  const mine = Math.max(0, own - already);
  // Lo que otra persona pague de más no reduce tu parte.
  return { mine, all: Math.max(mine, row.payment - already - arrived) };
}

export type OpenInstallment = { date: string; amount: number };

/**
 * Cuotas que la persona aún no paga. Un pago ligado a una cuota (`due_date`) la
 * cierra aunque sea menor (lo que falte queda para el final, p. ej. intereses);
 * los abonos libres van cubriendo las cuotas abiertas más viejas.
 */
export function openInstallments(
  share: SharePart,
  schedule: { rows: Array<{ date: string; payment: number }> },
  payments: SharePaymentLike[],
): OpenInstallment[] {
  const obligation = scheduleObligation(schedule);
  const total = shareTotal(share, obligation);
  if (obligation <= 0 || total <= 0) return [];
  let pending = total - payments.reduce((sum, payment) => sum + payment.amount, 0);
  // Si editaste la deuda y esa fecha ya no existe, el pago cuenta como libre.
  const dates = new Set(schedule.rows.map((row) => row.date));
  const isTied = (payment: SharePaymentLike) =>
    payment.due_date !== null && dates.has(payment.due_date);
  const settled = new Set(payments.filter(isTied).map((payment) => payment.due_date));
  let free = payments
    .filter((payment) => !isTied(payment))
    .reduce((sum, payment) => sum + payment.amount, 0);

  const open: OpenInstallment[] = [];
  for (const row of schedule.rows) {
    if (pending <= 0) break;
    if (settled.has(row.date)) continue;
    const due = Math.round((row.payment * total) / obligation);
    const covered = Math.min(free, due);
    free -= covered;
    const amount = Math.min(pending, due - covered);
    if (amount <= 0) continue;
    pending -= amount;
    open.push({ date: row.date, amount });
  }
  return open;
}
