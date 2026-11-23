"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { getAccounts, getDebtShares, getDebts, getDebtsWithMetrics } from "@/lib/queries";
import type { ActionResult } from "@/lib/types";

const sharesSchema = z.object({
  memberId: z.number().int().positive(),
  pct: z.number().min(0).max(100).nullable().optional(),
  amount: z.number().int().nonnegative().nullable().optional(),
});

type ShareInput = z.input<typeof sharesSchema>;

function validateMembers(shares: ShareInput[]): string | null {
  const ids = shares.map((share) => share.memberId);
  if (new Set(ids).size !== ids.length) {
    return "Cada persona puede aparecer una sola vez";
  }
  return null;
}

/**
 * Reemplaza las partes de una deuda del módulo.
 * Acepta porcentaje o monto fijo; si llega monto, se guarda como monto y el
 * porcentaje se calcula al mostrar.
 */
export async function setDebtShares(
  debtId: number,
  input: ShareInput[],
): Promise<ActionResult> {
  const parsed = z.array(sharesSchema).safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const shares = parsed.data;
  const duplicate = validateMembers(shares);
  if (duplicate) return { ok: false, error: duplicate };

  const debt = getDebts(false).find((item) => item.id === debtId);
  if (!debt) return { ok: false, error: "Deuda no encontrada" };

  const pctTotal = shares
    .filter((share) => !share.amount)
    .reduce((sum, share) => sum + (share.pct ?? 0), 0);
  if (pctTotal > 100.0001) {
    return { ok: false, error: "Las partes suman más del 100 %" };
  }

  // Lo que falta por pagar de la deuda (saldo actual + intereses futuros)
  // para validar que las partes no superen lo pendiente.
  const metric = getDebtsWithMetrics().find((item) => item.id === debtId);
  const remainingToPay = metric
    ? metric.currentBalance + metric.remainingInterest
    : 0;
  const assignedTotal = shares.reduce((sum, share) => {
    if (share.amount && share.amount > 0) return sum + share.amount;
    return sum + Math.round(((share.pct ?? 0) / 100) * remainingToPay);
  }, 0);
  if (remainingToPay > 0 && assignedTotal > remainingToPay + 1) {
    return { ok: false, error: "Las partes superan lo que falta por pagar" };
  }

  const existing = db
    .prepare("SELECT id, member_id FROM debt_shares WHERE debt_id = ?")
    .all(debtId) as Array<{ id: number; member_id: number }>;
  const existingByMember = new Map(existing.map((row) => [row.member_id, row.id]));

  const keep = new Set<number>();
  try {
    tx(() => {
      for (const share of shares) {
        const amount = share.amount && share.amount > 0 ? Math.round(share.amount) : null;
        const pct = amount ? null : Math.max(0, Number(share.pct ?? 0));
        const currentId = existingByMember.get(share.memberId);
        if (currentId) {
          keep.add(currentId);
          db.prepare(
            "UPDATE debt_shares SET share_pct = ?, share_amount = ? WHERE id = ?",
          ).run(pct, amount, currentId);
        } else {
          const result = db.prepare(
            "INSERT INTO debt_shares (debt_id, member_id, share_pct, share_amount) VALUES (?, ?, ?, ?)",
          ).run(debtId, share.memberId, pct, amount);
          keep.add(lastId(result));
        }
      }
      for (const row of existing) {
        if (keep.has(row.id)) continue;
        // Al quitar a la persona se borran sus abonos y los movimientos que
        // creó la app (la cuenta vuelve al saldo anterior). La confirmación
        // la hace la interfaz antes de guardar.
        db.prepare(
          `DELETE FROM transactions WHERE id IN (
            SELECT transaction_id FROM debt_share_payments
            WHERE share_id = ? AND transaction_id IS NOT NULL
          )`,
        ).run(row.id);
        db.prepare("DELETE FROM debt_shares WHERE id = ?").run(row.id);
      }
    });
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudieron guardar las partes" };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** Reemplaza las partes de una cuenta (tarjeta o crédito) asignadas a personas. */
export async function setAccountShares(
  accountId: number,
  input: Array<{ memberId: number; amount: number }>,
): Promise<ActionResult> {
  const schema = z.array(
    z.object({
      memberId: z.number().int().positive(),
      amount: z.number().int().nonnegative(),
    }),
  );
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const shares = parsed.data;
  const duplicate = validateMembers(shares);
  if (duplicate) return { ok: false, error: duplicate };

  const account = getAccounts(true).find((item) => item.id === accountId);
  if (!account) return { ok: false, error: "Cuenta no encontrada" };

  const total = shares.reduce((sum, share) => sum + share.amount, 0);
  if (Math.abs(account.balance) > 0 && total > Math.abs(account.balance) + 1) {
    return { ok: false, error: "La suma supera el saldo de la cuenta" };
  }

  const existing = db
    .prepare("SELECT id, member_id FROM debt_shares WHERE account_id = ?")
    .all(accountId) as Array<{ id: number; member_id: number }>;
  const existingByMember = new Map(existing.map((row) => [row.member_id, row.id]));
  const keep = new Set<number>();

  try {
    tx(() => {
      for (const share of shares) {
        if (share.amount <= 0) continue;
        const currentId = existingByMember.get(share.memberId);
        if (currentId) {
          keep.add(currentId);
          db.prepare(
            "UPDATE debt_shares SET share_pct = NULL, share_amount = ? WHERE id = ?",
          ).run(share.amount, currentId);
        } else {
          const result = db.prepare(
            "INSERT INTO debt_shares (account_id, member_id, share_amount) VALUES (?, ?, ?)",
          ).run(accountId, share.memberId, share.amount);
          keep.add(lastId(result));
        }
      }
      for (const row of existing) {
        if (keep.has(row.id)) continue;
        db.prepare(
          `DELETE FROM transactions WHERE id IN (
            SELECT transaction_id FROM debt_share_payments
            WHERE share_id = ? AND transaction_id IS NOT NULL
          )`,
        ).run(row.id);
        db.prepare("DELETE FROM debt_shares WHERE id = ?").run(row.id);
      }
    });
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudieron guardar las partes" };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

const paymentSchema = z.object({
  shareId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().int().positive("El abono debe ser mayor a cero"),
  accountId: z.number().int().positive().nullable().optional(),
  createMovement: z.boolean().default(true),
  notes: z.string().max(300).nullable().optional(),
});

export async function registerSharePayment(
  input: z.input<typeof paymentSchema>,
): Promise<ActionResult<number>> {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;

  const share = getDebtShares().find((item) => item.id === data.shareId);
  if (!share) return { ok: false, error: "Parte no encontrada" };
  if (data.amount > (share.pending ?? 0)) {
    return { ok: false, error: "El abono supera lo que falta por pagar" };
  }
  if (data.createMovement && !data.accountId) {
    return { ok: false, error: "Selecciona la cuenta donde entró el dinero" };
  }

  try {
    return tx(() => {
      const result = db.prepare(
        `INSERT INTO debt_share_payments (share_id, date, amount, account_id, notes)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(
        data.shareId,
        data.date,
        data.amount,
        data.accountId ?? null,
        data.notes?.trim() || null,
      );
      const paymentId = lastId(result);

      if (data.createMovement && data.accountId) {
        const concept = share.debt_name ?? share.account_name ?? "deuda compartida";
        const description = `Abono de ${share.member_name ?? "familiar"} · ${concept}`.slice(0, 200);
        const transaction = db.prepare(
          `INSERT INTO transactions
            (date, type, amount, account_id, to_account_id, category_id, family_member_id, scope, counted, origin, description, notes, source)
           VALUES (?, 'income', ?, ?, NULL, NULL, ?, 'family', 1, 'share', ?, NULL, 'manual')`,
        ).run(
          data.date,
          data.amount,
          data.accountId,
          share.member_id,
          description,
        );
        db.prepare(
          "UPDATE debt_share_payments SET transaction_id = ? WHERE id = ?",
        ).run(lastId(transaction), paymentId);
      }

      revalidatePath("/", "layout");
      return { ok: true as const, data: paymentId };
    });
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar el abono" };
  }
}

export async function deleteSharePayment(id: number): Promise<ActionResult> {
  try {
    const payment = db
      .prepare("SELECT transaction_id FROM debt_share_payments WHERE id = ?")
      .get(id) as { transaction_id: number | null } | undefined;
    if (!payment) return { ok: false, error: "Abono no encontrado" };
    tx(() => {
      if (payment.transaction_id) {
        db.prepare("DELETE FROM transactions WHERE id = ?").run(payment.transaction_id);
      }
      db.prepare("DELETE FROM debt_share_payments WHERE id = ?").run(id);
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar el abono" };
  }
}
