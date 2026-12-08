import { db } from "@/lib/db";

/** Suma (o resta, con delta negativo) un abono al préstamo y ajusta su estado. */
export function setFamilyPaid(entryId: number, delta: number): void {
  db.prepare(
    "UPDATE family_entries SET paid_amount = MIN(amount, MAX(0, paid_amount + ?)) WHERE id = ?",
  ).run(delta, entryId);
  db.prepare(
    `UPDATE family_entries SET status = CASE
       WHEN paid_amount >= amount THEN 'settled'
       WHEN paid_amount > 0 THEN 'partial' ELSE 'pending' END
     WHERE id = ?`,
  ).run(entryId);
}
