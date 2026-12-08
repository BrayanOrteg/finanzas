import { db, lastId, tx } from "@/lib/db";
import type { ShareMethod } from "@/lib/finance/shares";
import { todayISO } from "@/lib/finance/dates";
import { getDebtShares } from "@/lib/queries";
import type { DebtShare } from "@/lib/types";

/**
 * Escritura de abonos de deudas compartidas, sin `revalidatePath`: la usan las
 * acciones y el registro automático al abrir la app.
 */

const concept = (share: DebtShare) => share.debt_name ?? share.account_name ?? "deuda compartida";

/** Tu transferencia a la tarjeta con la plata (o el cruce) de esa persona. */
export function passToCard(
  paymentId: number,
  share: DebtShare,
  input: { date: string; amount: number; fromAccountId: number },
): void {
  const transfer = db.prepare(
    `INSERT INTO transactions
      (date, type, amount, account_id, to_account_id, family_member_id, scope, counted, origin, description, source)
     VALUES (?, 'transfer', ?, ?, ?, ?, 'family', 1, 'share', ?, 'manual')`,
  ).run(
    input.date,
    input.amount,
    input.fromAccountId,
    share.card_id ?? null,
    share.member_id,
    `Pago a ${share.card_name} por ${share.member_name ?? "familiar"} · ${concept(share)}`.slice(0, 200),
  );
  db.prepare("UPDATE debt_share_payments SET card_transaction_id = ? WHERE id = ?").run(
    lastId(transfer),
    paymentId,
  );
}

/** Registra un abono y sus movimientos. Llámala dentro de una transacción. */
export function insertSharePayment(
  share: DebtShare,
  input: {
    date: string;
    amount: number;
    method: ShareMethod;
    /** Cuenta tuya donde entró la plata ('account'). */
    accountId?: number | null;
    dueDate?: string | null;
    /** Cuenta desde la que ya pagaste la tarjeta ('account' y 'offset'). */
    cardPaidFrom?: number | null;
    notes?: string | null;
  },
): number {
  const accountId =
    input.method === "direct"
      ? (share.card_id ?? null)
      : input.method === "account"
        ? (input.accountId ?? null)
        : null;
  const paymentId = lastId(
    db.prepare(
      `INSERT INTO debt_share_payments (share_id, date, amount, account_id, method, due_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      share.id,
      input.date,
      input.amount,
      accountId,
      input.method,
      input.dueDate ?? null,
      input.notes?.trim() || null,
    ),
  );
  if (accountId !== null) {
    const income = db.prepare(
      `INSERT INTO transactions
        (date, type, amount, account_id, family_member_id, scope, counted, origin, description, source)
       VALUES (?, 'income', ?, ?, ?, 'family', 1, 'share', ?, 'manual')`,
    ).run(
      input.date,
      input.amount,
      accountId,
      share.member_id,
      `Abono de ${share.member_name ?? "familiar"} · ${concept(share)}`.slice(0, 200),
    );
    db.prepare("UPDATE debt_share_payments SET transaction_id = ? WHERE id = ?").run(
      lastId(income),
      paymentId,
    );
  }
  if (input.cardPaidFrom && (input.method === "account" || input.method === "offset")) {
    passToCard(paymentId, share, {
      date: input.date,
      amount: input.amount,
      fromAccountId: input.cardPaidFrom,
    });
  }
  return paymentId;
}

/**
 * Borra los movimientos que creó la app para los abonos que cumplan `where`
 * (alias `p` = abono, `s` = parte): el ingreso y el pago a la tarjeta.
 */
export function deleteShareMovements(where: string, id: number): void {
  const ids = db
    .prepare(
      `SELECT p.transaction_id AS income, p.card_transaction_id AS transfer
       FROM debt_share_payments p JOIN debt_shares s ON s.id = p.share_id
       WHERE ${where}`,
    )
    .all(id) as Array<{ income: number | null; transfer: number | null }>;
  const remove = db.prepare("DELETE FROM transactions WHERE id = ?");
  for (const row of ids) {
    if (row.income) remove.run(row.income);
    if (row.transfer) remove.run(row.transfer);
  }
}

/**
 * Partes en automático: registra en la tarjeta cada cuota que ya venció desde
 * que se activó. Idempotente: cada pago queda ligado a su cuota.
 */
export function postAutoShares(today = todayISO()): string[] {
  return tx(() => {
    const labels: string[] = [];
    for (const share of getDebtShares(today)) {
      if (share.pay_mode !== "auto" || !share.auto_since || !share.card_id) continue;
      for (const item of share.openInstallments ?? []) {
        if (item.date > today || item.date < share.auto_since) continue;
        insertSharePayment(share, {
          date: item.date,
          amount: item.amount,
          method: "direct",
          dueDate: item.date,
          notes: "Registrado automáticamente al vencer la cuota",
        });
        labels.push(`${share.member_name} · ${concept(share)} (${item.date})`);
      }
    }
    return labels;
  });
}
