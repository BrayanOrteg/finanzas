"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { addFrequency, addMonthsISO, clampDayOfMonth, todayISO } from "@/lib/finance/dates";
import type { ActionResult } from "@/lib/types";

const ruleSchema = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Escribe un nombre").max(80),
  type: z.enum(["income", "expense", "transfer"]),
  amount: z.number().int().positive("El monto debe ser mayor a cero"),
  accountId: z.number().int().positive("Selecciona una cuenta"),
  toAccountId: z.number().int().positive().nullable().optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  frequency: z.enum(["weekly", "biweekly", "monthly", "yearly"]),
  intervalCount: z.number().int().min(1).max(12).default(1),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  autoPost: z.boolean().default(true),
});

export type RecurringInput = z.input<typeof ruleSchema>;

function firstRun(
  startDate: string,
  frequency: "weekly" | "biweekly" | "monthly" | "yearly",
  dayOfMonth?: number | null,
): string {
  if (frequency !== "monthly" || !dayOfMonth) return startDate;
  const candidate = clampDayOfMonth(startDate, dayOfMonth);
  if (candidate >= startDate) return candidate;
  return clampDayOfMonth(addMonthsISO(startDate, 1), dayOfMonth);
}

export async function saveRecurringRule(
  input: RecurringInput,
): Promise<ActionResult<number>> {
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;
  if (data.type === "transfer" && !data.toAccountId) {
    return { ok: false, error: "Selecciona la cuenta destino" };
  }
  const nextRun = firstRun(data.startDate, data.frequency, data.dayOfMonth);

  try {
    if (data.id) {
      db.prepare(
        `UPDATE recurring_rules SET name = ?, type = ?, amount = ?, account_id = ?, to_account_id = ?,
          category_id = ?, frequency = ?, interval_count = ?, day_of_month = ?, start_date = ?,
          end_date = ?, next_run = ?, auto_post = ? WHERE id = ?`,
      ).run(
        data.name,
        data.type,
        data.amount,
        data.accountId,
        data.type === "transfer" ? (data.toAccountId ?? null) : null,
        data.type === "transfer" ? null : (data.categoryId ?? null),
        data.frequency,
        data.intervalCount,
        data.dayOfMonth ?? null,
        data.startDate,
        data.endDate ?? null,
        nextRun,
        data.autoPost ? 1 : 0,
        data.id,
      );
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }

    const result = db.prepare(
      `INSERT INTO recurring_rules
        (name, type, amount, account_id, to_account_id, category_id, frequency, interval_count,
         day_of_month, start_date, end_date, next_run, auto_post)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      data.name,
      data.type,
      data.amount,
      data.accountId,
      data.type === "transfer" ? (data.toAccountId ?? null) : null,
      data.type === "transfer" ? null : (data.categoryId ?? null),
      data.frequency,
      data.intervalCount,
      data.dayOfMonth ?? null,
      data.startDate,
      data.endDate ?? null,
      nextRun,
      data.autoPost ? 1 : 0,
    );
    revalidatePath("/", "layout");
    return { ok: true, data: lastId(result) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar el recurrente" };
  }
}

export async function setRecurringActive(id: number, active: boolean): Promise<ActionResult> {
  try {
    db.prepare("UPDATE recurring_rules SET active = ? WHERE id = ?").run(active ? 1 : 0, id);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo actualizar" };
  }
}

/**
 * Marca (o desmarca) el mes actual como pagado para un recurrente.
 * Ese mes no se cuenta en calendario, proyección ni "aplicar pendientes".
 */
export async function setRecurringSkipped(
  id: number,
  month: string | null,
): Promise<ActionResult> {
  if (month && !/^\d{4}-\d{2}$/.test(month)) {
    return { ok: false, error: "Mes inválido" };
  }
  try {
    db.prepare("UPDATE recurring_rules SET skipped_month = ? WHERE id = ?").run(
      month,
      id,
    );
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo actualizar el recurrente" };
  }
}

export async function deleteRecurringRule(id: number): Promise<ActionResult> {
  try {
    db.prepare("DELETE FROM recurring_rules WHERE id = ?").run(id);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar" };
  }
}

type DueRule = {
  id: number;
  name: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  account_id: number;
  to_account_id: number | null;
  category_id: number | null;
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  interval_count: number;
  day_of_month: number | null;
  end_date: string | null;
  next_run: string;
  skipped_month: string | null;
  active: number;
};

export async function postDueRecurring(): Promise<ActionResult<{ posted: number }>> {
  const today = todayISO();
  const rules = db
    .prepare(
      // auto_post = 0 es una decisión del usuario: el recurrente se muestra en
      // el calendario pero no se registra solo al aplicar pendientes.
      "SELECT * FROM recurring_rules WHERE active = 1 AND auto_post = 1 AND next_run <= ? ORDER BY next_run",
    )
    .all(today) as unknown as DueRule[];

  try {
    // Insertar y avanzar `next_run` son la misma decisión: si se separan, un
    // fallo a mitad deja el movimiento registrado con la fecha de pendiente sin
    // mover y el siguiente "Aplicar pendientes" lo vuelve a insertar.
    const posted = tx(() => {
    const insert = db.prepare(
      `INSERT INTO transactions
        (date, type, amount, account_id, to_account_id, category_id, scope, description, source, recurring_id)
       VALUES (?, ?, ?, ?, ?, ?, 'personal', ?, 'recurring', ?)`,
    );
    const update = db.prepare(
      "UPDATE recurring_rules SET next_run = ?, active = ? WHERE id = ?",
    );

    let count = 0;
    for (const rule of rules) {
      let next = rule.next_run;
      let guard = 0;
      while (next <= today && guard < 120) {
        // Mes marcado como pagado: no lo registres, pasa al siguiente.
        if (rule.skipped_month && next.slice(0, 7) === rule.skipped_month) {
          next = addFrequency(next, rule.frequency, rule.interval_count);
          if (rule.frequency === "monthly" && rule.day_of_month) {
            next = clampDayOfMonth(next, rule.day_of_month);
          }
          if (rule.end_date && next > rule.end_date) break;
          guard += 1;
          continue;
        }
        insert.run(
          next,
          rule.type,
          rule.amount,
          rule.account_id,
          rule.to_account_id,
          rule.category_id,
          rule.name,
          rule.id,
        );
        count += 1;
        next = addFrequency(next, rule.frequency, rule.interval_count);
        if (rule.frequency === "monthly" && rule.day_of_month) {
          next = clampDayOfMonth(next, rule.day_of_month);
        }
        if (rule.end_date && next > rule.end_date) break;
        guard += 1;
      }
      const active = rule.end_date && next > rule.end_date ? 0 : rule.active;
      update.run(next, active, rule.id);
    }
      return count;
    });

    revalidatePath("/", "layout");
    return { ok: true, data: { posted } };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudieron registrar los recurrentes" };
  }
}

export async function postRecurringNow(id: number): Promise<ActionResult> {
  const rule = db
    .prepare("SELECT * FROM recurring_rules WHERE id = ?")
    .get(id) as unknown as DueRule | undefined;
  if (!rule) return { ok: false, error: "Recurrente no encontrado" };

  try {
    tx(() => {
    db.prepare(
      `INSERT INTO transactions
        (date, type, amount, account_id, to_account_id, category_id, scope, description, source, recurring_id)
       VALUES (?, ?, ?, ?, ?, ?, 'personal', ?, 'recurring', ?)`,
    ).run(
      rule.next_run,
      rule.type,
      rule.amount,
      rule.account_id,
      rule.to_account_id,
      rule.category_id,
      rule.name,
      rule.id,
    );

    let next = addFrequency(rule.next_run, rule.frequency, rule.interval_count);
    if (rule.frequency === "monthly" && rule.day_of_month) {
      next = clampDayOfMonth(next, rule.day_of_month);
    }
    db.prepare("UPDATE recurring_rules SET next_run = ? WHERE id = ?").run(next, rule.id);
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar el movimiento" };
  }
}
