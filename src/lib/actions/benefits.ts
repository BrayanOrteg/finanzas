"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import type { ActionResult } from "@/lib/types";

const semesterSchema = z.object({
  year: z.number().int().min(1990).max(2200),
  half: z.union([z.literal(1), z.literal(2)]),
});

/**
 * Liga un semestre de prima al ingreso con que llegó. Desde ahí el calendario
 * deja de esperarla y los totales usan el monto real del movimiento.
 */
export async function linkPrimaReceipt(
  input: z.input<typeof semesterSchema> & { transactionId: number },
): Promise<ActionResult> {
  const parsed = semesterSchema
    .extend({ transactionId: z.number().int().positive() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos inválidos" };
  const { year, half, transactionId } = parsed.data;
  try {
    const movement = db
      .prepare("SELECT type FROM transactions WHERE id = ?")
      .get(transactionId) as { type: string } | undefined;
    if (!movement) return { ok: false, error: "Ese movimiento ya no existe" };
    if (movement.type !== "income") return { ok: false, error: "La prima tiene que ser un ingreso" };
    const other = db
      .prepare("SELECT year, half FROM prima_receipts WHERE transaction_id = ?")
      .get(transactionId) as { year: number; half: number } | undefined;
    if (other && (other.year !== year || other.half !== half)) {
      return { ok: false, error: "Ese movimiento ya es la prima de otro semestre" };
    }
    db.prepare(
      `INSERT INTO prima_receipts (year, half, transaction_id) VALUES (?, ?, ?)
       ON CONFLICT (year, half) DO UPDATE SET transaction_id = excluded.transaction_id`,
    ).run(year, half, transactionId);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo vincular la prima" };
  }
}

/** Vuelve a esperar la prima de ese semestre. El movimiento no se toca. */
export async function unlinkPrimaReceipt(
  input: z.input<typeof semesterSchema>,
): Promise<ActionResult> {
  const parsed = semesterSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos inválidos" };
  try {
    db.prepare("DELETE FROM prima_receipts WHERE year = ? AND half = ?").run(
      parsed.data.year,
      parsed.data.half,
    );
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo desvincular la prima" };
  }
}
