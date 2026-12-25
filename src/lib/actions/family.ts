"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { setFamilyPaid } from "@/lib/family-payments";
import { deleteShareMovements } from "@/lib/share-payments";
import type { ActionResult, FamilyEntry } from "@/lib/types";

const memberSchema = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Escribe un nombre").max(60),
  relationship: z.string().max(40).nullable().optional(),
});

export async function saveFamilyMember(
  input: z.input<typeof memberSchema>,
): Promise<ActionResult<number>> {
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;
  try {
    if (data.id) {
      db.prepare("UPDATE family_members SET name = ?, relationship = ? WHERE id = ?").run(
        data.name,
        data.relationship?.trim() || null,
        data.id,
      );
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }
    const result = db.prepare(
      "INSERT INTO family_members (name, relationship) VALUES (?, ?)",
    ).run(data.name, data.relationship?.trim() || null);
    revalidatePath("/", "layout");
    return { ok: true, data: lastId(result) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar el familiar" };
  }
}

export async function deleteFamilyMember(id: number): Promise<ActionResult> {
  try {
    // Varias escrituras: o entran todas o ninguna.
    return tx(() => {
      // Los movimientos que creó la app para este familiar se van con él.
      db.prepare(
        `DELETE FROM transactions WHERE family_entry_id IN (
          SELECT id FROM family_entries WHERE member_id = ?
        )`,
      ).run(id);
      db.prepare(
        `DELETE FROM transactions WHERE id IN (
          SELECT transaction_id FROM family_entries
          WHERE member_id = ? AND transaction_id IS NOT NULL
        )`,
      ).run(id);
      deleteShareMovements("s.member_id = ?", id);
      db.prepare("DELETE FROM family_members WHERE id = ?").run(id);
      revalidatePath("/", "layout");
      return { ok: true };
    });
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar el familiar" };
  }
}

const entrySchema = z.object({
  id: z.number().int().positive().optional(),
  memberId: z.number().int().positive("Selecciona un familiar"),
  direction: z.enum(["they_owe_me", "i_owe_them"]),
  amount: z.number().int().positive("El monto debe ser mayor a cero"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  accountId: z.number().int().positive().nullable().optional(),
  transactionId: z.number().int().positive().nullable().optional(),
  /** true = el movimiento ya está registrado en la cuenta vinculada. */
  countedInAccount: z.boolean().default(false),
  description: z.string().max(200).default(""),
});

export async function saveFamilyEntry(
  input: z.input<typeof entrySchema>,
): Promise<ActionResult<number>> {
  const parsed = entrySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;

  if (!data.countedInAccount && !data.accountId) {
    return {
      ok: false,
      error: "Selecciona la cuenta donde se registra el movimiento",
    };
  }

  try {
    return tx(() => {
      const existing = data.id
        ? (db
            .prepare("SELECT transaction_id FROM family_entries WHERE id = ?")
            .get(data.id) as { transaction_id: number | null } | undefined)
        : undefined;
      if (data.id && !existing) {
        return { ok: false, error: "Registro no encontrado" };
      }

      let transactionId: number | null = existing?.transaction_id ?? null;

      if (data.countedInAccount) {
        // El movimiento ya está en la cuenta: si existía uno vinculado pasa a
        // informativo para que no se descuente otra vez.
        if (transactionId) {
          db.prepare("UPDATE transactions SET counted = 0 WHERE id = ?").run(transactionId);
        }
      } else if (data.accountId) {
        const type = data.direction === "they_owe_me" ? "expense" : "income";
        const description = data.description.trim() || (
          data.direction === "they_owe_me" ? "Préstamo a familiar" : "Dinero de familiar"
        );
        if (transactionId) {
          db.prepare(
            `UPDATE transactions SET date = ?, type = ?, amount = ?, account_id = ?,
              category_id = NULL, family_member_id = ?, scope = 'family', counted = 1,
              description = ?, source = 'manual' WHERE id = ?`,
          ).run(
            data.date,
            type,
            data.amount,
            data.accountId,
            data.memberId,
            description,
            transactionId,
          );
        } else {
          const result = db.prepare(
            `INSERT INTO transactions
              (date, type, amount, account_id, to_account_id, category_id, family_member_id, scope, counted, description, notes, source)
             VALUES (?, ?, ?, ?, NULL, NULL, ?, 'family', 1, ?, NULL, 'manual')`,
          ).run(
            data.date,
            type,
            data.amount,
            data.accountId,
            data.memberId,
            description,
          );
          transactionId = lastId(result);
        }
      }

      if (data.id) {
        db.prepare(
          `UPDATE family_entries SET member_id = ?, direction = ?, amount = ?, date = ?,
            due_date = ?, account_id = ?, transaction_id = ?, counted_in_account = ?,
            description = ? WHERE id = ?`,
        ).run(
          data.memberId,
          data.direction,
          data.amount,
          data.date,
          data.dueDate ?? null,
          data.accountId ?? null,
          transactionId,
          data.countedInAccount ? 1 : 0,
          data.description.trim(),
          data.id,
        );
        // El monto pudo bajar de lo ya abonado: recorta lo pagado y el estado.
        setFamilyPaid(data.id, 0);
        revalidatePath("/", "layout");
        return { ok: true, data: data.id };
      }
      const result = db.prepare(
        `INSERT INTO family_entries
          (member_id, direction, amount, date, due_date, account_id, transaction_id, counted_in_account, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        data.memberId,
        data.direction,
        data.amount,
        data.date,
        data.dueDate ?? null,
        data.accountId ?? null,
        transactionId,
        data.countedInAccount ? 1 : 0,
        data.description.trim(),
      );
      revalidatePath("/", "layout");
      return { ok: true, data: lastId(result) };
    });
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar el registro" };
  }
}

const familyPaymentSchema = z.object({
  entryId: z.number().int().positive(),
  amount: z.number().int().positive("Monto inválido"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Cuenta que se mueve; null = cruce de cuentas, sin movimiento. */
  accountId: z.number().int().positive().nullable(),
});

/**
 * Abono de un préstamo familiar. Mueve la cuenta elegida: entra si te pagan,
 * sale si pagas tú. Va con origin 'share' porque devolver un préstamo no es
 * ingreso ni gasto: si contara, inflaría tus promedios del mes.
 */
export async function registerFamilyPayment(
  input: z.input<typeof familyPaymentSchema>,
): Promise<ActionResult> {
  const parsed = familyPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;
  try {
    const result = tx((): ActionResult => {
      const row = db
        .prepare(
          `SELECT e.*, m.name AS member_name FROM family_entries e
           JOIN family_members m ON m.id = e.member_id WHERE e.id = ?`,
        )
        .get(data.entryId) as unknown as FamilyEntry | undefined;
      if (!row) return { ok: false, error: "Registro no encontrado" };
      if (data.amount > row.amount - row.paid_amount) {
        return { ok: false, error: "El abono supera lo que falta por pagar" };
      }
      if (data.accountId !== null) {
        const theyPay = row.direction === "they_owe_me";
        const label = theyPay ? `Abono de ${row.member_name}` : `Abono a ${row.member_name}`;
        db.prepare(
          `INSERT INTO transactions
            (date, type, amount, account_id, family_member_id, scope, counted, origin, description, source, family_entry_id)
           VALUES (?, ?, ?, ?, ?, 'family', 1, 'share', ?, 'manual', ?)`,
        ).run(
          data.date,
          theyPay ? "income" : "expense",
          data.amount,
          data.accountId,
          row.member_id,
          `${label} · ${row.description || "Préstamo"}`.slice(0, 200),
          row.id,
        );
      }
      setFamilyPaid(row.id, data.amount);
      return { ok: true };
    });
    if (result.ok) revalidatePath("/", "layout");
    return result;
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar el abono" };
  }
}

export async function deleteFamilyEntry(id: number): Promise<ActionResult> {
  try {
    return tx(() => {
      const row = db
        .prepare("SELECT transaction_id FROM family_entries WHERE id = ?")
        .get(id) as { transaction_id: number | null } | undefined;
      if (!row) return { ok: false, error: "Registro no encontrado" };

      // Los dos los creó la app: el movimiento del préstamo y sus abonos. Sin el
      // préstamo sobran, y dejar los abonos inflaría la cuenta.
      db.prepare("DELETE FROM transactions WHERE family_entry_id = ?").run(id);
      if (row.transaction_id) {
        db.prepare("DELETE FROM transactions WHERE id = ?").run(row.transaction_id);
      }
      db.prepare("DELETE FROM family_entries WHERE id = ?").run(id);
      revalidatePath("/", "layout");
      return { ok: true };
    });
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar el registro" };
  }
}
