/**
 * Migración de las fechas de cuota (M-1).
 *
 * Antes, desde la segunda cuota se repetía el día de la PRIMERA cuota: una
 * tarjeta que paga el 31 con la primera cuota el 28 de febrero quedaba en 28
 * todos los meses. Ahora manda el día de pago. Las marcas de "cuota pagada" y
 * los abonos ligados a una cuota se guardaron con la fecha vieja y se emparejan
 * por fecha exacta, así que hay que moverlas a la fecha nueva.
 *
 * Recibe la conexión: corre dentro de `migrate()` y no puede importar `db.ts`.
 * Los lotes de pago (`debt_payment_batches.due_date`) no se tocan: cubren varias
 * deudas y nada calcula con esa fecha.
 */
import type { DatabaseSync } from "node:sqlite";
import { addMonthsISO, clampDayOfMonth } from "@/lib/finance/dates";
import {
  buildSchedule,
  firstPaymentDateOf,
  type AmortizationInput,
} from "@/lib/finance/amortization";
import { scheduleInputFor } from "@/lib/finance/card";
import type { Debt } from "@/lib/types";

export const PAYMENT_DATES_KEY = "migration_payment_dates";

/** Fechas de la fórmula anterior: el día de la primera cuota se repetía. */
export function legacyRowDates(input: AmortizationInput, count: number): string[] {
  const first = firstPaymentDateOf(input);
  const day = input.firstPaymentDate
    ? Number(input.firstPaymentDate.slice(8, 10))
    : (input.paymentDay ?? Number(first.slice(8, 10)));
  return Array.from({ length: count }, (_, index) =>
    clampDayOfMonth(addMonthsISO(first, index), day),
  );
}

export type PaymentDatesResult = {
  /** Registros movidos a la fecha nueva (marcas + abonos). */
  moved: number;
  /** Deudas que no se pudieron migrar. */
  failed: number[];
};

export function migratePaymentDates(database: DatabaseSync): PaymentDatesResult | null {
  const done = database
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(PAYMENT_DATES_KEY) as { value: string } | undefined;
  if (done?.value === "done") return null;

  const debts = database
    .prepare(
      `SELECT d.*, a.type AS account_type, a.statement_day, a.payment_day AS card_payment_day
       FROM debts d LEFT JOIN accounts a ON a.id = d.account_id`,
    )
    .all() as unknown as Array<
    Debt & { account_type: string | null; statement_day: number | null; card_payment_day: number | null }
  >;
  const moveMark = database.prepare(
    "UPDATE debt_paid_marks SET due_date = ? WHERE debt_id = ? AND due_date = ?",
  );
  const moveSharePayment = database.prepare(
    `UPDATE debt_share_payments SET due_date = ?
     WHERE due_date = ? AND share_id IN (SELECT id FROM debt_shares WHERE debt_id = ?)`,
  );

  const result: PaymentDatesResult = { moved: 0, failed: [] };
  for (const debt of debts) {
    // Una deuda rara no puede dejar a las demás sin migrar.
    database.exec("SAVEPOINT payment_dates");
    try {
      const card =
        debt.account_type === "credit_card"
          ? { statementDay: debt.statement_day, paymentDay: debt.card_payment_day }
          : null;
      const input = scheduleInputFor(debt, card);
      const current = buildSchedule(input).rows.map((row) => row.date);
      const legacy = legacyRowDates(input, current.length);
      current.forEach((date, index) => {
        if (legacy[index] === date) return;
        result.moved += Number(moveMark.run(date, debt.id, legacy[index]).changes);
        result.moved += Number(moveSharePayment.run(date, legacy[index], debt.id).changes);
      });
      database.exec("RELEASE payment_dates");
    } catch (error) {
      database.exec("ROLLBACK TO payment_dates");
      database.exec("RELEASE payment_dates");
      result.failed.push(debt.id);
      console.error(`No se pudieron migrar las fechas de la deuda ${debt.id}`, error);
    }
  }

  database
    .prepare(
      `INSERT INTO settings (key, value) VALUES (?, 'done')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(PAYMENT_DATES_KEY);
  return result;
}
