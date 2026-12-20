"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { postAutoShares } from "@/lib/share-payments";
import { nextSalaryDate } from "@/lib/finance/calendar";
import { addFrequency, addMonthsISO, clampDayOfMonth, todayISO } from "@/lib/finance/dates";
import { nextReserveDate } from "@/lib/finance/reserves";
import { getSettings } from "@/lib/queries";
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
  /** Apartar la plata y descontarla solo cuando se use. */
  reserve: z.boolean().default(false),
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
  if (data.reserve && data.type !== "expense") {
    return { ok: false, error: "Solo se puede apartar plata para un gasto" };
  }
  // Un apartado nunca se registra solo: eso es justo lo que evita.
  const autoPost = data.autoPost && !data.reserve;
  let nextRun = firstRun(data.startDate, data.frequency, data.dayOfMonth);

  try {
    if (data.id) {
      // Editar la regla no puede devolver la próxima fecha a una que ya se
      // registró: el siguiente arranque duplicaría ese movimiento.
      const previous = db
        .prepare(
          `SELECT start_date, frequency, interval_count, day_of_month, next_run, reserve,
             (SELECT MAX(date) FROM transactions WHERE recurring_id = r.id) AS last_posted
           FROM recurring_rules r WHERE id = ?`,
        )
        .get(data.id) as
        | {
            start_date: string;
            frequency: string;
            interval_count: number;
            day_of_month: number | null;
            next_run: string;
            reserve: number;
            last_posted: string | null;
          }
        | undefined;
      if (
        previous &&
        previous.start_date === data.startDate &&
        previous.frequency === data.frequency &&
        previous.interval_count === data.intervalCount &&
        previous.day_of_month === (data.dayOfMonth ?? null)
      ) {
        nextRun = previous.next_run;
      }
      // En reglas mensuales basta con que ese mes ya esté registrado: mover el
      // día del 27 al 30 no debe cobrar noviembre dos veces.
      // Un apartado se usa en cualquier fecha: ahí manda `next_run`.
      const posted = data.reserve ? null : (previous?.last_posted ?? null);
      const alreadyPosted = (date: string) =>
        posted !== null &&
        (data.frequency === "monthly"
          ? date.slice(0, 7) <= posted.slice(0, 7)
          : date <= posted);
      for (let guard = 0; alreadyPosted(nextRun) && guard < 3000; guard += 1) {
        nextRun = addFrequency(nextRun, data.frequency, data.intervalCount);
        if (data.frequency === "monthly" && data.dayOfMonth) {
          nextRun = clampDayOfMonth(nextRun, data.dayOfMonth);
        }
      }
      // Si dejaba de apartarse con uno abierto, los meses que pasaron sin usarlo
      // se registrarían todos de golpe.
      if (previous?.reserve && !data.reserve && nextRun <= todayISO()) {
        nextRun = nextReserveDate(
          {
            next_run: nextRun,
            end_date: null,
            frequency: data.frequency,
            interval_count: data.intervalCount,
            day_of_month: data.dayOfMonth ?? null,
          },
          todayISO(),
        );
      }
      db.prepare(
        `UPDATE recurring_rules SET name = ?, type = ?, amount = ?, account_id = ?, to_account_id = ?,
          category_id = ?, frequency = ?, interval_count = ?, day_of_month = ?, start_date = ?,
          end_date = ?, next_run = ?, auto_post = ?, reserve = ? WHERE id = ?`,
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
        autoPost ? 1 : 0,
        data.reserve ? 1 : 0,
        data.id,
      );
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }

    const result = db.prepare(
      `INSERT INTO recurring_rules
        (name, type, amount, account_id, to_account_id, category_id, frequency, interval_count,
         day_of_month, start_date, end_date, next_run, auto_post, reserve)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      autoPost ? 1 : 0,
      data.reserve ? 1 : 0,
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
  reserve: number;
};

export async function postDueRecurring(): Promise<
  ActionResult<{ posted: number; labels: string[] }>
> {
  const today = todayISO();
  const rules = db
    .prepare(
      // auto_post = 0 es una decisión del usuario: el recurrente se muestra en
      // el calendario pero no se registra solo al aplicar pendientes.
      "SELECT * FROM recurring_rules WHERE active = 1 AND auto_post = 1 AND reserve = 0 AND next_run <= ? ORDER BY next_run",
    )
    .all(today) as unknown as DueRule[];

  const labels: string[] = [];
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
        labels.push(`${rule.name} (${next})`);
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
    return { ok: true, data: { posted, labels } };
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
  if (rule.reserve) return { ok: false, error: "Es un apartado: regístralo con “Lo usé”" };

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

const reserveUseSchema = z.object({
  id: z.number().int().positive(),
  amount: z.number().int().positive("El monto debe ser mayor a cero"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function findReserve(id: number): DueRule | undefined {
  return db
    .prepare("SELECT * FROM recurring_rules WHERE id = ? AND reserve = 1")
    .get(id) as unknown as DueRule | undefined;
}

/** Cierra el apartado vigente y programa el siguiente. */
function closeReserve(rule: DueRule, closedOn: string): void {
  const next = nextReserveDate(rule, closedOn);
  const active = rule.end_date && next > rule.end_date ? 0 : rule.active;
  db.prepare("UPDATE recurring_rules SET next_run = ?, active = ? WHERE id = ?").run(
    next,
    active,
    rule.id,
  );
}

/** "Lo usé": registra el gasto real y cierra el apartado (lo que sobre queda libre). */
export async function spendReserve(
  input: z.input<typeof reserveUseSchema>,
): Promise<ActionResult> {
  const parsed = reserveUseSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const { id, amount, date } = parsed.data;
  if (date > todayISO()) return { ok: false, error: "La fecha no puede ser futura" };
  const rule = findReserve(id);
  if (!rule) return { ok: false, error: "Apartado no encontrado" };
  try {
    tx(() => {
      db.prepare(
        `INSERT INTO transactions
          (date, type, amount, account_id, to_account_id, category_id, scope, description, source, recurring_id)
         VALUES (?, 'expense', ?, ?, NULL, ?, 'personal', ?, 'recurring', ?)`,
      ).run(date, amount, rule.account_id, rule.category_id, rule.name, rule.id);
      closeReserve(rule, date);
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo registrar el uso" };
  }
}

/** "Liberar": la plata vuelve a estar disponible sin registrar ningún gasto. */
export async function releaseReserve(id: number): Promise<ActionResult> {
  const rule = findReserve(id);
  if (!rule) return { ok: false, error: "Apartado no encontrado" };
  try {
    closeReserve(rule, todayISO());
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo liberar el apartado" };
  }
}

/**
 * La regla "Salario" que la app necesita para AUTO-registrar la nómina.
 *
 * El sueldo vive en los ajustes (`monthly_income` + `salary_day`) y la app lo
 * sintetiza en calendarios y proyecciones, pero NUNCA fue un movimiento real:
 * "Aplicar pendientes" solo registra `recurring_rules` y no existía ninguna de
 * ingreso. Esta función crea la regla desde los ajustes (idempotente: si ya
 * existe una regla de ingreso con pinta de salario, no hace nada).
 *
 * La deduplicación contra el sueldo virtual ya existe en `calendarRulesFor`,
 * así que la proyección sigue contando UN salario al mes: la regla nueva solo
 * aporta el movimiento real cuando llega el día.
 */
function ensureSalaryRule(): void {
  const settings = getSettings();
  // monthly_income ya trae los auxilios: settings-view lo guarda como neto +
  // auxilios cuando usas el bloque de sueldo. Sumarlos aquí los contaría dos veces.
  const effective = Number(settings.monthly_income || 0);
  const day1 = Number(settings.salary_day || 0);
  if (effective <= 0 || !day1) return;

  const existing = db
    .prepare(
      `SELECT id FROM recurring_rules
       WHERE active = 1 AND type = 'income'
         AND (name LIKE '%salario%' OR name LIKE '%sueldo%'
              OR name LIKE '%nomina%' OR name LIKE '%nómina%'
              OR category_id = (SELECT id FROM categories WHERE name = 'Salario' AND kind = 'income'))
       LIMIT 1`,
    )
    .get() as { id: number } | undefined;
  if (existing) return;

  const account = db
    .prepare(
      `SELECT id FROM accounts
       WHERE archived = 0 AND type IN ('cash','bank','savings')
       ORDER BY CASE type WHEN 'cash' THEN 1 WHEN 'bank' THEN 2 ELSE 3 END, name
       LIMIT 1`,
    )
    .get() as { id: number } | undefined;
  if (!account) return;

  const category = db
    .prepare("SELECT id FROM categories WHERE name = 'Salario' AND kind = 'income'")
    .get() as { id: number } | undefined;

  const day2 = Number(settings.salary_day_2 || 0) || null;
  const perPayment = Math.floor(effective / (day2 ? 2 : 1));
  const today = todayISO();
  const insert = db.prepare(
    `INSERT INTO recurring_rules
      (name, type, amount, account_id, category_id, frequency, interval_count,
       day_of_month, start_date, next_run, active, auto_post)
     VALUES (?, 'income', ?, ?, ?, 'monthly', 1, ?, ?, ?, 1, 1)`,
  );
  tx(() => {
    const start1 = clampDayOfMonth(`${today.slice(0, 7)}-01`, day1);
    insert.run("Salario", perPayment, account.id, category?.id ?? null, day1, start1, nextSalaryDate(today, day1, null));
    if (day2) {
      const start2 = clampDayOfMonth(`${today.slice(0, 7)}-01`, day2);
      insert.run("Salario (2º pago)", perPayment, account.id, category?.id ?? null, day2, start2, nextSalaryDate(today, day2, null));
    }
  });
}

/**
 * Al abrir la app: asegura la regla del sueldo y registra todo lo vencido.
 * Lo que se registró vuelve como etiquetas para mostrarlo (no en silencio).
 */
export async function autoPostDue(): Promise<
  ActionResult<{ posted: number; labels: string[] }>
> {
  try {
    ensureSalaryRule();
  } catch (error) {
    // Crear la regla no puede impedir registrar lo ya pendiente.
    console.error(error);
  }
  const result = await postDueRecurring();
  let shareLabels: string[] = [];
  try {
    shareLabels = postAutoShares();
  } catch (error) {
    console.error(error);
  }
  if (shareLabels.length === 0) return result;
  revalidatePath("/", "layout");
  const labels = [...(result.ok ? (result.data?.labels ?? []) : []), ...shareLabels];
  return { ok: true, data: { posted: labels.length, labels } };
}
