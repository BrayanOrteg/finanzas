import { z } from "zod";
import { db, lastId } from "@/lib/db";

/**
 * Escritura de la tabla `debts`, sin `revalidatePath`: lo usan tanto la acción
 * `saveDebt` como el registro de una compra del plan, que necesita escribir la
 * deuda y su movimiento en la misma transacción.
 */
export const debtSchema = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Escribe un nombre").max(80),
  type: z.enum([
    "credit_card",
    "personal_loan",
    "mortgage",
    "vehicle",
    "student",
    "family",
    "other",
  ]),
  lender: z.string().max(80).nullable().optional(),
  principal: z.number().int().positive("El capital debe ser mayor a cero"),
  annualRateEa: z.number().min(0).max(200),
  termMonths: z.number().int().min(1).max(600),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentDay: z.number().int().min(1).max(31).nullable().optional(),
  firstPaymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  accountBalanceMode: z.enum(["auto", "account", "separate"]).default("auto"),
  monthlyPayment: z.number().int().positive().nullable().optional(),
  extraPayment: z.number().int().nonnegative().default(0),
  accountId: z.number().int().positive().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export type DebtInput = z.input<typeof debtSchema>;
export type DebtRow = z.output<typeof debtSchema>;

export function writeDebt(data: DebtRow): number {
  if (data.id) {
    db.prepare(
      `UPDATE debts SET name = ?, type = ?, lender = ?, principal = ?, annual_rate_ea = ?,
        term_months = ?, start_date = ?, payment_day = ?, first_payment_date = ?,
        monthly_payment = ?, extra_payment = ?,
        account_id = ?, account_balance_mode = ?, notes = ? WHERE id = ?`,
    ).run(
      data.name,
      data.type,
      data.lender?.trim() || null,
      data.principal,
      data.annualRateEa,
      data.termMonths,
      data.startDate,
      data.paymentDay ?? null,
      data.firstPaymentDate ?? null,
      data.monthlyPayment ?? null,
      data.extraPayment,
      data.accountId ?? null,
      data.accountBalanceMode,
      data.notes?.trim() || null,
      data.id,
    );
    return data.id;
  }

  const result = db.prepare(
    `INSERT INTO debts
      (name, type, lender, principal, annual_rate_ea, term_months, start_date, payment_day, first_payment_date, monthly_payment, extra_payment, account_id, account_balance_mode, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    data.name,
    data.type,
    data.lender?.trim() || null,
    data.principal,
    data.annualRateEa,
    data.termMonths,
    data.startDate,
    data.paymentDay ?? null,
    data.firstPaymentDate ?? null,
    data.monthlyPayment ?? null,
    data.extraPayment,
    data.accountId ?? null,
    data.accountBalanceMode,
    data.notes?.trim() || null,
  );
  return lastId(result);
}

/**
 * Borra la deuda y lo que la app creó para ella: los abonos de partes
 * compartidas y los movimientos que registraron esos abonos. Hay que borrar los
 * movimientos antes: si no, quedaría ingreso real en la cuenta sin deuda que lo
 * explique. Llénala dentro de la transacción del llamador.
 */
export function removeDebt(id: number): void {
  db.prepare(
    `DELETE FROM transactions WHERE id IN (
      SELECT p.transaction_id FROM debt_share_payments p
      JOIN debt_shares s ON s.id = p.share_id
      WHERE s.debt_id = ? AND p.transaction_id IS NOT NULL
    )`,
  ).run(id);
  db.prepare("DELETE FROM debts WHERE id = ?").run(id);
}
