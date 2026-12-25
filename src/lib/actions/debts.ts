"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { debtSchema, removeDebt, writeDebt, type DebtInput } from "@/lib/debt-row";
import { todayISO } from "@/lib/finance/dates";
import { pendingForDueDate } from "@/lib/finance/shares";
import { getDebtOverview } from "@/lib/queries";
import type { ActionResult } from "@/lib/types";

export type { DebtInput } from "@/lib/debt-row";

export async function saveDebt(input: DebtInput): Promise<ActionResult<number>> {
  const parsed = debtSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  try {
    const id = writeDebt(parsed.data);
    revalidatePath("/", "layout");
    return { ok: true, data: id };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar la deuda" };
  }
}

export async function deleteDebt(id: number): Promise<ActionResult> {
  try {
    tx(() => removeDebt(id));
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar la deuda" };
  }
}

/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Pagar un corte. Dos modos:                                          */
/*  - 'mine': sale de tu bolsillo solo tu fracción (las partes ajenas  */
/*    siguen debiéndose y siguen apareciendo).                         */
/*  - 'all':  adelantas también la parte de las otras personas: baja la */
/*    tarjeta, pero cada una te la sigue debiendo a ti.                 */
/* Una deuda 100 % ajena nunca entra: de ahí no sale plata tuya.        */
/* ------------------------------------------------------------------ */

const paySchema = z.object({
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fromAccountId: z.number().int().positive(),
  mode: z.enum(["mine", "all"]).default("mine"),
});

export async function payDebtDueDate(
  input: z.input<typeof paySchema>,
): Promise<ActionResult<{ rows: number; total: number; mode: "mine" | "all" }>> {
  const parsed = paySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos inválidos" };
  const { dueDate, fromAccountId, mode } = parsed.data;

  const from = db
    .prepare("SELECT id, type FROM accounts WHERE id = ? AND archived = 0")
    .get(fromAccountId) as { id: number; type: string } | undefined;
  if (!from || !["cash", "bank", "savings"].includes(from.type)) {
    return { ok: false, error: "Elige una cuenta tuya (efectivo, banco o ahorros)" };
  }

  // getDebtOverview (no getDebtsWithMetrics): la fracción propia necesita las
  // `shares` de cada deuda, y solo el overview las trae.
  const due = getDebtOverview().items.flatMap((debt) => {
    const pending = pendingForDueDate(debt, dueDate);
    const amount = mode === "all" ? pending.all : pending.mine;
    if (amount <= 0) return [];
    const inside =
      debt.account_id !== null && (debt.account_balance_mode ?? "auto") !== "separate";
    return [{
      debtId: debt.id,
      name: debt.name,
      amount,
      dest: inside ? debt.account_id : null,
    }];
  });
  if (due.length === 0) {
    return {
      ok: false,
      error:
        mode === "all"
          ? "No hay cuotas que puedas pagar en esa fecha."
          : "No queda nada de tu parte en esa fecha.",
    };
  }

  try {
    const total = tx(() => {
      const sum = due.reduce((acc, item) => acc + item.amount, 0);
      const batch = db
        .prepare(
          `INSERT INTO debt_payment_batches (due_date, amount, from_account_id)
           VALUES (?, ?, ?)`,
        )
        .run(dueDate, sum, fromAccountId);
      const batchId = lastId(batch);

      const mark = db.prepare(
        "INSERT INTO debt_paid_marks (debt_id, due_date, batch_id, paid_amount) VALUES (?, ?, ?, ?)",
      );

      // `amount` es lo que sale de tu bolsillo en este lote: tu fracción de la
      // fila o la cuota completa. Lo que pase de tu fracción es un adelanto: baja
      // el banco (ver splitDebtBalance) pero no lo que la persona te debe.
      for (const item of due) mark.run(item.debtId, dueDate, batchId, item.amount);

      // Un movimiento por destino: las deudas dentro de una tarjeta se pagan
      // transfiriendo a ESA tarjeta; el resto es gasto. Así el saldo del banco
      // baja lo mismo que la proyección deja de contar.
      const byDest = new Map<number | null, { sum: number; names: string[] }>();
      for (const item of due) {
        const group = byDest.get(item.dest) ?? { sum: 0, names: [] };
        group.sum += item.amount;
        group.names.push(item.name);
        byDest.set(item.dest, group);
      }
      const mes = new Date(`${dueDate}T00:00:00`).toLocaleDateString("es-CO", { month: "short" }).replace(".", "");
      const label = (names: string[]) =>
        `Pago corte ${Number(dueDate.slice(8, 10))} ${mes} · ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}`;
      const insertMove = db.prepare(
        `INSERT INTO transactions
          (date, type, amount, account_id, to_account_id, category_id, scope, description, source, origin, payment_batch_id)
         VALUES (?, ?, ?, ?, ?, ?, 'personal', ?, 'manual', 'debt', ?)`,
      );
      const today = todayISO();
      for (const [dest, group] of byDest) {
        if (dest !== null) {
          insertMove.run(today, "transfer", group.sum, fromAccountId, dest, null, label(group.names), batchId);
        } else {
          const category = db
            .prepare("SELECT id FROM categories WHERE name = 'Deudas' AND kind = 'expense'")
            .get() as { id: number } | undefined;
          insertMove.run(today, "expense", group.sum, fromAccountId, null, category?.id ?? null, label(group.names), batchId);
        }
      }
      return sum;
    });

    revalidatePath("/", "layout");
    return { ok: true, data: { rows: due.length, total, mode } };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar el pago" };
  }
}

/** Deshace un lote: borra las marcas y los movimientos que creó. */
export async function undoDebtPaymentBatch(batchId: number): Promise<ActionResult> {
  try {
    tx(() => {
      db.prepare("DELETE FROM debt_payment_batches WHERE id = ?").run(batchId);
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo deshacer el pago" };
  }
}
