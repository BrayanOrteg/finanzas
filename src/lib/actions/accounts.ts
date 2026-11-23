"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId } from "@/lib/db";
import { getDebtOverview } from "@/lib/queries";
import type { ActionResult } from "@/lib/types";

const accountSchema = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Escribe un nombre").max(80),
  type: z.enum(["cash", "bank", "savings", "credit_card", "loan", "investment"]),
  initialBalance: z.number().int().default(0),
  creditLimit: z.number().int().nonnegative().nullable().optional(),
  statementDay: z.number().int().min(1).max(31).nullable().optional(),
  paymentDay: z.number().int().min(1).max(31).nullable().optional(),
  color: z.string().max(20).nullable().optional(),
});

export type AccountInput = z.input<typeof accountSchema>;

export async function saveAccount(input: AccountInput): Promise<ActionResult<number>> {
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;

  try {
    if (data.id) {
      db.prepare(
        `UPDATE accounts SET name = ?, type = ?, initial_balance = ?, credit_limit = ?,
          statement_day = ?, payment_day = ?, color = ? WHERE id = ?`,
      ).run(
        data.name,
        data.type,
        data.initialBalance,
        data.creditLimit ?? null,
        data.statementDay ?? null,
        data.paymentDay ?? null,
        data.color ?? null,
        data.id,
      );
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }

    const result = db.prepare(
      `INSERT INTO accounts (name, type, initial_balance, credit_limit, statement_day, payment_day, color)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      data.name,
      data.type,
      data.initialBalance,
      data.creditLimit ?? null,
      data.statementDay ?? null,
      data.paymentDay ?? null,
      data.color ?? null,
    );
    revalidatePath("/", "layout");
    return { ok: true, data: lastId(result) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar la cuenta" };
  }
}

export async function setAccountArchived(id: number, archived: boolean): Promise<ActionResult> {
  try {
    db.prepare("UPDATE accounts SET archived = ? WHERE id = ?").run(archived ? 1 : 0, id);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo actualizar la cuenta" };
  }
}

export async function deleteAccount(id: number): Promise<ActionResult> {
  try {
    const row = db
      .prepare("SELECT COUNT(*) AS n FROM transactions WHERE account_id = ? OR to_account_id = ?")
      .get(id, id) as { n: number };
    if (Number(row.n) > 0) {
      return {
        ok: false,
        error: "La cuenta tiene movimientos. Archívala en lugar de eliminarla.",
      };
    }
    db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar la cuenta" };
  }
}

/**
 * Marca qué parte del saldo SIN MAPEAR de una tarjeta/crédito no te
 * corresponde. No cambia el saldo del banco ni oculta la advertencia de que
 * ese saldo sigue sin mapear: solo evita que cuente como deuda tuya.
 */
export async function setAccountUnmodeledExclusion(
  accountId: number,
  excluded: number,
): Promise<ActionResult> {
  if (!Number.isFinite(excluded) || excluded < 0) {
    return { ok: false, error: "Monto inválido" };
  }
  const account = db.prepare("SELECT id FROM accounts WHERE id = ?").get(accountId);
  if (!account) return { ok: false, error: "Cuenta no encontrada" };

  try {
    const overview = getDebtOverview();
    const entry = overview.unmodeled.find((item) => item.accountId === accountId);
    // Sin resto sin mapear no hay nada que ajustar: escribir aquí pondría el flag
    // "no es mío" en 0 y borraría en silencio una decisión del usuario.
    if (!entry) return { ok: false, error: "Esa cuenta no tiene saldo sin mapear." };
    const value = Math.min(Math.round(excluded), entry.balance);

    db.prepare("UPDATE accounts SET unmodeled_other = ? WHERE id = ?").run(value, accountId);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo ajustar el saldo sin mapear" };
  }
}
