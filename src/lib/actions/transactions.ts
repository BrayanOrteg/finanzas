"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { setFamilyPaid } from "@/lib/family-payments";
import { deleteShareMovements } from "@/lib/share-payments";
import type { ActionResult } from "@/lib/types";

const transactionSchema = z.object({
  id: z.number().int().positive().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  type: z.enum(["income", "expense", "transfer"]),
  amount: z.number().int().positive("El monto debe ser mayor a cero"),
  accountId: z.number().int().positive("Selecciona una cuenta"),
  toAccountId: z.number().int().positive().nullable().optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  familyMemberId: z.number().int().positive().nullable().optional(),
  scope: z.enum(["personal", "family"]).default("personal"),
  /** false = informativo: ya está incluido en el saldo de la cuenta. */
  counted: z.boolean().default(true),
  description: z.string().max(200).default(""),
  notes: z.string().max(2000).nullable().optional(),
});

export type TransactionInput = z.input<typeof transactionSchema>;

export async function saveTransaction(input: TransactionInput): Promise<ActionResult<number>> {
  const parsed = transactionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;

  if (data.type === "transfer") {
    if (!data.toAccountId) return { ok: false, error: "Selecciona la cuenta destino" };
    if (data.toAccountId === data.accountId) {
      return { ok: false, error: "La cuenta origen y destino deben ser distintas" };
    }
  }

  // Una transferencia es una sola fila con DOS piernas: marcarla como
  // informativa cancelaría el cargo y el abono a la vez, y el dinero
  // desaparecería de las dos cuentas. Su `counted` siempre es 1.
  const counted = data.type === "transfer" ? 1 : data.counted ? 1 : 0;

  const categoryId = data.type === "transfer" ? null : (data.categoryId ?? null);
  const familyMemberId = data.scope === "family" ? (data.familyMemberId ?? null) : null;
  const scope = data.type === "transfer" ? "personal" : data.scope;

  try {
    if (data.id) {
      db.prepare(
        `UPDATE transactions SET
          date = ?, type = ?, amount = ?, account_id = ?, to_account_id = ?,
          category_id = ?, family_member_id = ?, scope = ?, counted = ?,
          description = ?, notes = ?
         WHERE id = ?`,
      ).run(
        data.date,
        data.type,
        data.amount,
        data.accountId,
        data.type === "transfer" ? (data.toAccountId ?? null) : null,
        categoryId,
        familyMemberId,
        scope,
        counted,
        data.description.trim(),
        data.notes?.trim() || null,
        data.id,
      );
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }

    const result = db.prepare(
      `INSERT INTO transactions
        (date, type, amount, account_id, to_account_id, category_id, family_member_id, scope, counted, description, notes, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')`,
    ).run(
      data.date,
      data.type,
      data.amount,
      data.accountId,
      data.type === "transfer" ? (data.toAccountId ?? null) : null,
      categoryId,
      familyMemberId,
      scope,
      counted,
      data.description.trim(),
      data.notes?.trim() || null,
    );

    revalidatePath("/", "layout");
    return { ok: true, data: lastId(result) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar el movimiento" };
  }
}

export async function deleteTransaction(id: number): Promise<ActionResult> {
  try {
    tx(() => {
      // Si es el ingreso de un abono compartido, el abono se va con él: si no,
      // la persona aparecería pagada con plata que ya no está en la cuenta.
      const payment = db
        .prepare("SELECT id FROM debt_share_payments WHERE transaction_id = ?")
        .get(id) as { id: number } | undefined;
      if (payment) {
        deleteShareMovements("p.id = ?", payment.id);
        db.prepare("DELETE FROM debt_share_payments WHERE id = ?").run(payment.id);
      }
      // Lo mismo con el abono de un préstamo familiar: vuelve a quedar pendiente.
      const repayment = db
        .prepare("SELECT family_entry_id, amount FROM transactions WHERE id = ?")
        .get(id) as { family_entry_id: number | null; amount: number } | undefined;
      if (repayment?.family_entry_id) setFamilyPaid(repayment.family_entry_id, -repayment.amount);
      db.prepare("DELETE FROM transactions WHERE id = ?").run(id);
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar el movimiento" };
  }
}

const importRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().max(200).default(""),
  amount: z.number().int().positive(),
  type: z.enum(["income", "expense"]),
});

export type ImportRowInput = z.input<typeof importRowSchema>;

export async function importTransactions(input: {
  accountId: number;
  categoryId?: number | null;
  scope?: "personal" | "family";
  rows: ImportRowInput[];
}): Promise<ActionResult<{ inserted: number; skipped: number }>> {
  if (!input.accountId) return { ok: false, error: "Selecciona la cuenta destino" };
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    return { ok: false, error: "No hay filas para importar" };
  }
  if (input.rows.length > 5000) {
    return { ok: false, error: "Máximo 5.000 filas por importación" };
  }

  const rows = input.rows
    .map((row) => importRowSchema.safeParse(row))
    .filter((result) => result.success)
    .map((result) => result.data);

  if (!rows.length) return { ok: false, error: "Ninguna fila tiene datos válidos" };

  // Con un id que no existe, el INSERT falla y se deshace todo: mejor decir por qué.
  const account = db
    .prepare("SELECT archived FROM accounts WHERE id = ?")
    .get(input.accountId) as { archived: number } | undefined;
  if (!account || account.archived) {
    return { ok: false, error: "La cuenta no existe o está archivada" };
  }
  if (input.categoryId && !db.prepare("SELECT 1 FROM categories WHERE id = ?").get(input.categoryId)) {
    return { ok: false, error: "La categoría no existe" };
  }

  let inserted = 0;
  let skipped = 0;

  try {
    tx(() => {
      const insert = db.prepare(
        `INSERT OR IGNORE INTO transactions
          (date, type, amount, account_id, category_id, scope, description, source, external_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'csv', ?)`,
      );
      for (const row of rows) {
        const hash = createHash("sha256")
          .update(`${row.date}|${row.type}|${row.amount}|${row.description}|${input.accountId}`)
          .digest("hex");
        const result = insert.run(
          row.date,
          row.type,
          row.amount,
          input.accountId,
          input.categoryId ?? null,
          input.scope ?? "personal",
          row.description.trim(),
          hash,
        );
        if (Number(result.changes) > 0) inserted += 1;
        else skipped += 1;
      }
    });

    revalidatePath("/", "layout");
    return { ok: true, data: { inserted, skipped } };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "Falló la importación. Revisa el archivo e intenta de nuevo." };
  }
}
