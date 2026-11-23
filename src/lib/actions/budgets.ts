"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import type { ActionResult } from "@/lib/types";

const budgetSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  categoryId: z.number().int().positive(),
  amount: z.number().int().nonnegative(),
});

export async function setBudget(input: z.input<typeof budgetSchema>): Promise<ActionResult> {
  const parsed = budgetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos inválidos" };
  const { month, categoryId, amount } = parsed.data;

  try {
    if (amount <= 0) {
      db.prepare("DELETE FROM budgets WHERE month = ? AND category_id = ?").run(month, categoryId);
    } else {
      db.prepare(
        `INSERT INTO budgets (month, category_id, amount) VALUES (?, ?, ?)
         ON CONFLICT(month, category_id) DO UPDATE SET amount = excluded.amount`,
      ).run(month, categoryId, amount);
    }
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar el presupuesto" };
  }
}

export async function copyBudgets(fromMonth: string, toMonth: string): Promise<ActionResult<number>> {
  try {
    const result = db.prepare(
      `INSERT INTO budgets (month, category_id, amount)
       SELECT ?, category_id, amount FROM budgets WHERE month = ?
       ON CONFLICT(month, category_id) DO NOTHING`,
    ).run(toMonth, fromMonth);
    revalidatePath("/", "layout");
    return { ok: true, data: Number(result.changes) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo copiar el presupuesto" };
  }
}

export async function deleteBudget(month: string, categoryId: number): Promise<ActionResult> {
  try {
    db.prepare("DELETE FROM budgets WHERE month = ? AND category_id = ?").run(month, categoryId);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar el presupuesto" };
  }
}
