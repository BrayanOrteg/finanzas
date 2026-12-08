"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { debtSchema, writeDebt, removeDebt, type DebtInput, type DebtRow } from "@/lib/debt-row";
import { todayISO } from "@/lib/finance/dates";
import type { ActionResult, WishlistStatus } from "@/lib/types";

const wishlistSchema = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Escribe un nombre").max(100),
  amount: z.number().int().positive("El monto debe ser mayor a cero"),
  targetDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  accountId: z.number().int().positive().nullable().optional(),
  paymentMethod: z.enum(["cash", "credit_card"]).default("cash"),
  installments: z.number().int().min(1).max(60).default(1),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  notes: z.string().max(1000).nullable().optional(),
});

export type WishlistInput = z.input<typeof wishlistSchema>;

function accountType(accountId: number | null | undefined): string | null {
  if (!accountId) return null;
  const row = db
    .prepare("SELECT type FROM accounts WHERE id = ?")
    .get(accountId) as { type: string } | undefined;
  return row?.type ?? null;
}

export async function saveWishlistItem(
  input: WishlistInput,
): Promise<ActionResult<number>> {
  const parsed = wishlistSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;

  if (data.paymentMethod === "credit_card") {
    if (!data.accountId) {
      return { ok: false, error: "Selecciona la tarjeta de crédito" };
    }
    if (accountType(data.accountId) !== "credit_card") {
      return { ok: false, error: "La cuenta seleccionada no es una tarjeta de crédito" };
    }
  }

  try {
    if (data.id) {
      db.prepare(
        `UPDATE wishlist_items SET name = ?, amount = ?, target_date = ?, category_id = ?,
          account_id = ?, payment_method = ?, installments = ?, priority = ?, notes = ?
         WHERE id = ?`,
      ).run(
        data.name,
        data.amount,
        data.targetDate ?? null,
        data.categoryId ?? null,
        data.accountId ?? null,
        data.paymentMethod,
        data.installments,
        data.priority,
        data.notes?.trim() || null,
        data.id,
      );
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }

    const result = db.prepare(
      `INSERT INTO wishlist_items
        (name, amount, target_date, category_id, account_id, payment_method, installments, priority, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      data.name,
      data.amount,
      data.targetDate ?? null,
      data.categoryId ?? null,
      data.accountId ?? null,
      data.paymentMethod,
      data.installments,
      data.priority,
      data.notes?.trim() || null,
    );
    revalidatePath("/", "layout");
    return { ok: true, data: lastId(result) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar la compra" };
  }
}

/**
 * Cambia el estado de una compra. Volver a "planeada" DESHACE lo que la compra
 * creó (el movimiento en la cuenta y la deuda con sus cuotas): si no, al marcarla
 * comprada otra vez se sumaría un segundo gasto por la misma compra y el primero
 * quedaría sin nada que lo apunte. Borrar la compra conserva el movimiento, porque
 * esa plata sí se gastó.
 */
export async function setWishlistStatus(
  id: number,
  status: WishlistStatus,
): Promise<ActionResult<{ undidTransactionId: number | null; undidDebtId: number | null }>> {
  const current = db
    .prepare(
      "SELECT status, purchased_transaction_id, purchased_debt_id FROM wishlist_items WHERE id = ?",
    )
    .get(id) as
    | { status: WishlistStatus; purchased_transaction_id: number | null; purchased_debt_id: number | null }
    | undefined;
  if (!current) return { ok: false, error: "Compra no encontrada" };

  const undo = current.status === "purchased" && status !== "purchased";
  try {
    const undone = tx(() => {
      if (undo) {
        if (current.purchased_debt_id) removeDebt(current.purchased_debt_id);
        if (current.purchased_transaction_id) {
          db.prepare("DELETE FROM transactions WHERE id = ?").run(
            current.purchased_transaction_id,
          );
        }
        db.prepare(
          "UPDATE wishlist_items SET purchased_transaction_id = NULL, purchased_debt_id = NULL WHERE id = ?",
        ).run(id);
      }
      db.prepare("UPDATE wishlist_items SET status = ? WHERE id = ?").run(status, id);
      return {
        undidTransactionId: undo ? current.purchased_transaction_id : null,
        undidDebtId: undo ? current.purchased_debt_id : null,
      };
    });
    revalidatePath("/", "layout");
    return { ok: true, data: undone };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo actualizar la compra" };
  }
}

export async function deleteWishlistItem(id: number): Promise<ActionResult> {
  try {
    db.prepare("DELETE FROM wishlist_items WHERE id = ?").run(id);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar la compra" };
  }
}

type StoredItem = {
  id: number;
  name: string;
  amount: number;
  target_date: string | null;
  category_id: number | null;
  account_id: number | null;
  payment_method: "cash" | "credit_card";
  installments: number;
  status: WishlistStatus;
  notes: string | null;
};

/**
 * Convierte una compra planeada en un movimiento real.
 * - Efectivo/débito: descuenta la cuenta líquida.
 * - Tarjeta: la compra es DOS registros de la misma plata (el gasto que sube el
 *   saldo de la tarjeta y la deuda que aporta el plan de cuotas), así que se
 *   escriben en una sola transacción. Si una de las dos fallara, la plata
 *   desaparecería de "Tu deuda" o se contaría dos veces.
 */
export async function purchaseWishlistItem(
  id: number,
  debt?: DebtInput | null,
): Promise<ActionResult<{ transactionId: number; debtId: number | null }>> {
  const item = db
    .prepare("SELECT * FROM wishlist_items WHERE id = ?")
    .get(id) as unknown as StoredItem | undefined;
  if (!item) return { ok: false, error: "Compra no encontrada" };
  if (item.status === "purchased") {
    return { ok: false, error: "Esta compra ya está registrada" };
  }
  const isCard = item.payment_method === "credit_card";
  if (isCard && !debt) {
    return { ok: false, error: "Define las condiciones de la deuda" };
  }

  let parsedDebt: DebtRow | null = null;
  if (debt) {
    const result = debtSchema.safeParse(debt);
    if (!result.success) {
      return { ok: false, error: result.error.issues[0]?.message ?? "Datos inválidos" };
    }
    parsedDebt = result.data;
    // La deuda de una compra vive dentro del saldo de la tarjeta: el gasto ya
    // está ahí. Permitir "aparte" contaría la misma plata dos veces.
    parsedDebt = { ...parsedDebt, accountBalanceMode: "account", accountId: item.account_id };
  }

  const accountId = item.account_id;
  if (!accountId) {
    return { ok: false, error: "Elige la cuenta donde va esta compra" };
  }

  const today = todayISO();
  const date =
    item.target_date && item.target_date <= today ? item.target_date : today;

  try {
    const created = tx(() => {
      const debtId = parsedDebt ? writeDebt({ ...parsedDebt, id: undefined }) : null;
      const result = db.prepare(
        `INSERT INTO transactions
          (date, type, amount, account_id, category_id, scope, description, notes, source)
         VALUES (?, 'expense', ?, ?, ?, 'personal', ?, ?, 'manual')`,
      ).run(
        date,
        // Con tarjeta manda el valor de la deuda: si en el formulario pusiste el
        // total de la compra (no solo tu parte), eso fue lo que cobró el banco.
        parsedDebt?.principal ?? item.amount,
        accountId, item.category_id, item.name, item.notes);
      const transactionId = lastId(result);
      db.prepare(
        "UPDATE wishlist_items SET status = 'purchased', purchased_transaction_id = ?, purchased_debt_id = ? WHERE id = ?",
      ).run(transactionId, debtId, id);
      return { transactionId, debtId };
    });

    revalidatePath("/", "layout");
    return { ok: true, data: created };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar la compra" };
  }
}
