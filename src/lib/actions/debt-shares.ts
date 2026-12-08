"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { todayISO } from "@/lib/finance/dates";
import { scheduleObligation, shareTotal } from "@/lib/finance/shares";
import { getAccounts, getDebtShares, getDebts, getDebtsWithMetrics } from "@/lib/queries";
import { deleteShareMovements, insertSharePayment, passToCard } from "@/lib/share-payments";
import type { ActionResult, DebtShare } from "@/lib/types";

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

  // Las partes se calculan sobre la obligación completa (capital + intereses),
  // igual que en getDebtShares.
  const metric = getDebtsWithMetrics().find((item) => item.id === debtId);
  const obligation = metric ? scheduleObligation(metric.schedule) : 0;
  const assignedTotal = shares.reduce((sum, share) => {
    if (share.amount && share.amount > 0) return sum + share.amount;
    return sum + Math.round(((share.pct ?? 0) / 100) * obligation);
  }, 0);
  if (obligation > 0 && assignedTotal > obligation + 1) {
    return { ok: false, error: "Las partes superan el total de la deuda" };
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
          const shareId = lastId(result);
          keep.add(shareId);
          // Cuotas que ya habían vencido al asignar la parte: no se le cobran.
          // Quedan anotadas en el historial y se pueden borrar si no las pagó.
          // Las que pagaste tú completas sí te las debe (son un adelanto).
          const total = shareTotal({ share_pct: pct, share_amount: amount }, obligation);
          for (const row of metric?.schedule.rows ?? []) {
            const due = Math.round((row.payment * total) / obligation);
            if (row.date >= todayISO() || due <= 0 || metric?.paidFractions.has(row.date)) continue;
            db.prepare(
              `INSERT INTO debt_share_payments (share_id, date, amount, method, due_date, notes)
               VALUES (?, ?, ?, 'prior', ?, 'Cuota anterior a registrar su parte')`,
            ).run(shareId, row.date, due, row.date);
          }
        }
      }
      for (const row of existing) {
        if (keep.has(row.id)) continue;
        // Al quitar a la persona se borran sus abonos y los movimientos que
        // creó la app (la cuenta vuelve al saldo anterior). La confirmación
        // la hace la interfaz antes de guardar.
        deleteShareMovements("s.id = ?", row.id);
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
        deleteShareMovements("s.id = ?", row.id);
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

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const paymentSchema = z.object({
  shareId: z.number().int().positive(),
  date: dateSchema,
  amount: z.number().int().positive("El abono debe ser mayor a cero"),
  method: z.enum(["direct", "account", "offset", "prior"]),
  accountId: z.number().int().positive().nullable().optional(),
  /** Cuota que cierra; null = abono libre. */
  dueDate: dateSchema.nullable().optional(),
  /** Cuenta desde la que ya pagaste la tarjeta con esta plata. */
  cardPaidFrom: z.number().int().positive().nullable().optional(),
  notes: z.string().max(300).nullable().optional(),
});

function isLiquidAccount(id: number): boolean {
  return getAccounts().some(
    (account) => account.id === id && ["cash", "bank", "savings"].includes(account.type),
  );
}

export async function registerSharePayment(
  input: z.input<typeof paymentSchema>,
): Promise<ActionResult<number>> {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;

  try {
    const result = tx((): ActionResult<number> => {
      const share = getDebtShares().find((item) => item.id === data.shareId);
      if (!share) return { ok: false, error: "Parte no encontrada" };
      if (data.amount > (share.pending ?? 0)) {
        return { ok: false, error: "El abono supera lo que falta por pagar" };
      }
      if (data.dueDate && !share.openInstallments?.some((item) => item.date === data.dueDate)) {
        return { ok: false, error: "Esa cuota ya está pagada" };
      }
      if (data.method === "direct" && !share.card_id) {
        return { ok: false, error: "Esta deuda no está vinculada a una tarjeta" };
      }
      if (data.method === "account" && !(data.accountId && isLiquidAccount(data.accountId))) {
        return { ok: false, error: "Selecciona la cuenta donde entró el dinero" };
      }
      if (data.cardPaidFrom && !(share.card_id && isLiquidAccount(data.cardPaidFrom))) {
        return { ok: false, error: "Elige una cuenta tuya para pagar la tarjeta" };
      }
      return { ok: true, data: insertSharePayment(share, data) };
    });
    if (result.ok) revalidatePath("/", "layout");
    return result;
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar el abono" };
  }
}

/** "Ya pagué la tarjeta" con la plata que la persona te había dado a ti. */
export async function settleSharePaymentToCard(
  paymentId: number,
  fromAccountId: number,
): Promise<ActionResult> {
  if (!isLiquidAccount(fromAccountId)) {
    return { ok: false, error: "Elige una cuenta tuya (efectivo, banco o ahorros)" };
  }
  try {
    const result = tx((): ActionResult => {
      const share = getDebtShares().find((item) =>
        item.payments?.some((payment) => payment.id === paymentId),
      );
      const payment = share?.payments?.find((item) => item.id === paymentId);
      if (!share || !payment) return { ok: false, error: "Abono no encontrado" };
      if (
        !share.card_id ||
        payment.card_transaction_id !== null ||
        !["account", "offset"].includes(payment.method)
      ) {
        return { ok: false, error: "Ese abono ya está en la tarjeta" };
      }
      passToCard(paymentId, share, { date: todayISO(), amount: payment.amount, fromAccountId });
      return { ok: true };
    });
    if (result.ok) revalidatePath("/", "layout");
    return result;
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar el pago a la tarjeta" };
  }
}

/** Manual, automático o sin cuotas, para la parte de una persona en una deuda. */
export async function setSharePayMode(
  shareId: number,
  mode: DebtShare["pay_mode"],
): Promise<ActionResult> {
  if (!["manual", "auto", "free"].includes(mode)) return { ok: false, error: "Modo inválido" };
  try {
    const share = getDebtShares().find((item) => item.id === shareId);
    if (!share) return { ok: false, error: "Parte no encontrada" };
    if (mode === "auto" && !(share.debt_id && share.card_id)) {
      return { ok: false, error: "Solo funciona en deudas con cuotas dentro de una tarjeta" };
    }
    db.prepare("UPDATE debt_shares SET pay_mode = ?, auto_since = ? WHERE id = ?").run(
      mode,
      mode === "auto" ? todayISO() : null,
      shareId,
    );
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo cambiar el modo" };
  }
}

export async function deleteSharePayment(id: number): Promise<ActionResult> {
  try {
    tx(() => {
      deleteShareMovements("p.id = ?", id);
      db.prepare("DELETE FROM debt_share_payments WHERE id = ?").run(id);
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar el abono" };
  }
}
