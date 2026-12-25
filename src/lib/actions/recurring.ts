"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import { postAutoShares } from "@/lib/share-payments";
import {
  advanceRecurring,
  firstAnchor,
  firstOccurrenceFrom,
  monthRange,
  todayISO,
} from "@/lib/finance/dates";
import { isPausedOn, isSkippedOn } from "@/lib/finance/calendar";
import { nextReserveDate } from "@/lib/finance/reserves";
import { setSetting } from "@/lib/queries";
import { ADOPTION_NOTICE_KEY, ensureSalaryRule } from "@/lib/salary-rules";
import type { ActionResult, RecurringRule } from "@/lib/types";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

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
  /** Al crear con inicio pasado: registrar también las ocurrencias anteriores a hoy. */
  backfill: z.boolean().default(false),
  /** Pausa por fechas. Sin fin, sigue hasta reactivarla. */
  pausedFrom: isoDate.nullable().optional(),
  pausedUntil: isoDate.nullable().optional(),
});

export type RecurringInput = z.input<typeof ruleSchema>;

type Frequency = "weekly" | "biweekly" | "monthly" | "yearly";

/**
 * Primera fecha pendiente de una regla nueva. Sin `backfill`, lo anterior a hoy
 * no se registra (hoy sí, si toca); con `backfill`, todo desde el inicio.
 */
function firstRun(
  startDate: string,
  rule: { frequency: Frequency; interval_count: number; day_of_month: number | null },
  backfill: boolean,
): string {
  const anchor = firstAnchor(startDate, rule);
  return backfill ? anchor : firstOccurrenceFrom(anchor, todayISO(), rule);
}

/** Valida una pausa por fechas. Devuelve el error, o null si sirve. */
function pauseRangeError(
  from: string | null,
  until: string | null,
  reserve: boolean,
): string | null {
  if (!from && !until) return null;
  if (reserve) return "Un apartado no se pausa por fechas: usa el botón de pausa";
  if (!from) return "Indica desde cuándo se pausa";
  if (until && from > until) return "La pausa termina antes de empezar";
  if (!until && from <= todayISO()) {
    return "Para pausar desde hoy sin fecha de fin, usa el botón de pausa";
  }
  return null;
}

export async function saveRecurringRule(
  input: RecurringInput,
): Promise<ActionResult<number>> {
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;
  const managed = data.id
    ? (db
        .prepare("SELECT * FROM recurring_rules WHERE id = ? AND managed IS NOT NULL")
        .get(data.id) as unknown as RecurringRule | undefined)
    : undefined;
  if (managed) {
    // El sueldo se cambia en Ajustes: aquí solo nombre, cuenta, categoría, fin
    // y registro automático.
    data.type = "income";
    data.amount = managed.amount;
    data.frequency = managed.frequency;
    data.intervalCount = managed.interval_count;
    data.dayOfMonth = managed.day_of_month;
    data.startDate = managed.start_date;
    data.reserve = false;
  }
  if (data.type === "transfer" && !data.toAccountId) {
    return { ok: false, error: "Selecciona la cuenta destino" };
  }
  if (data.reserve && data.type !== "expense") {
    return { ok: false, error: "Solo se puede apartar plata para un gasto" };
  }
  // Un apartado nunca se registra solo: eso es justo lo que evita.
  const autoPost = data.autoPost && !data.reserve;
  const pausedFrom = data.pausedFrom || null;
  const pausedUntil = data.pausedUntil || null;
  const rangeError = pauseRangeError(pausedFrom, pausedUntil, data.reserve);
  if (rangeError) return { ok: false, error: rangeError };
  const recurrence = {
    frequency: data.frequency,
    interval_count: data.intervalCount,
    day_of_month: data.dayOfMonth ?? null,
  };
  // Al editar se parte del inicio y más abajo se salta lo que ya pasó: así
  // cambiar el día no pierde el pago de este mes ni revive meses viejos.
  let nextRun = firstRun(
    data.startDate,
    recurrence,
    data.id ? true : data.backfill && !data.reserve,
  );

  try {
    if (data.id) {
      // Editar la regla no puede devolver la próxima fecha a una que ya se
      // registró: el siguiente arranque duplicaría ese movimiento.
      const previous = db
        .prepare(
          `SELECT start_date, frequency, interval_count, day_of_month, next_run, reserve, skipped_on,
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
            skipped_on: string | null;
            last_posted: string | null;
          }
        | undefined;
      const sameSchedule = Boolean(
        previous &&
        previous.start_date === data.startDate &&
        previous.frequency === data.frequency &&
        previous.interval_count === data.intervalCount &&
        previous.day_of_month === (data.dayOfMonth ?? null),
      );
      if (sameSchedule && previous) nextRun = previous.next_run;
      // En reglas mensuales basta con que ese mes ya esté registrado: mover el
      // día del 27 al 30 no debe cobrar noviembre dos veces.
      // Un apartado se usa en cualquier fecha: ahí manda `next_run`.
      const posted = data.reserve ? null : (previous?.last_posted ?? null);
      const alreadyPosted = (date: string) =>
        posted !== null &&
        (data.frequency === "monthly"
          ? date.slice(0, 7) <= posted.slice(0, 7)
          : date <= posted);
      // Tampoco antes del periodo que ya estaba pendiente: lo anterior se
      // registró o se decidió no registrar.
      const pendingFrom = previous?.next_run ?? null;
      const beforePending = (date: string) =>
        pendingFrom !== null &&
        (data.frequency === "monthly"
          ? date.slice(0, 7) < pendingFrom.slice(0, 7)
          : date < pendingFrom);
      for (
        let guard = 0;
        (alreadyPosted(nextRun) || beforePending(nextRun)) && guard < 3000;
        guard += 1
      ) {
        nextRun = advanceRecurring(nextRun, recurrence);
      }
      // "Ya pagué" marca una fecha: si la fecha cambió, la marca ya no aplica.
      const skippedOn =
        previous?.skipped_on && previous.skipped_on === nextRun && !data.reserve
          ? previous.skipped_on
          : null;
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
          end_date = ?, next_run = ?, auto_post = ?, reserve = ?, skipped_on = ?,
          paused_from = ?, paused_until = ? WHERE id = ?`,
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
        skippedOn,
        pausedFrom,
        pausedUntil,
        data.id,
      );
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }

    const result = db.prepare(
      `INSERT INTO recurring_rules
        (name, type, amount, account_id, to_account_id, category_id, frequency, interval_count,
         day_of_month, start_date, end_date, next_run, auto_post, reserve, paused_from, paused_until)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      pausedFrom,
      pausedUntil,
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
    const rule = db.prepare("SELECT * FROM recurring_rules WHERE id = ?").get(id) as unknown as
      | DueRule
      | undefined;
    if (!rule) return { ok: false, error: "Recurrente no encontrado" };
    const today = todayISO();
    // Lo que venció durante la pausa no ocurrió: al reactivar se salta. Un
    // apartado conserva su fecha, porque ahí `next_run` dice si está abierto.
    const resuming = active && (!rule.active || isPausedOn(rule, today));
    const nextRun =
      resuming && !rule.reserve ? firstOccurrenceFrom(rule.next_run, today, rule) : rule.next_run;
    // Reactivar termina la pausa de hoy; una programada para después se conserva.
    const keepRange = !resuming || (rule.paused_from !== null && rule.paused_from > today);
    db.prepare(
      `UPDATE recurring_rules SET active = ?, next_run = ?, paused_from = ?, paused_until = ?,
         skipped_on = CASE WHEN skipped_on = ? THEN skipped_on END
       WHERE id = ?`,
    ).run(
      active ? 1 : 0,
      nextRun,
      keepRange ? rule.paused_from : null,
      keepRange ? rule.paused_until : null,
      nextRun,
      id,
    );
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo actualizar" };
  }
}

/**
 * "Ya pagué": marca la próxima ocurrencia (`next_run`) como pagada por fuera.
 * Esa fecha no se cuenta en calendario ni proyección, y no se registra; las
 * demás siguen igual. `skipped = false` la vuelve a contar.
 */
export async function setRecurringSkipped(
  id: number,
  skipped: boolean,
): Promise<ActionResult> {
  try {
    const rule = db.prepare("SELECT * FROM recurring_rules WHERE id = ?").get(id) as unknown as
      | DueRule
      | undefined;
    if (!rule) return { ok: false, error: "Recurrente no encontrado" };
    if (skipped) {
      if (rule.reserve) return { ok: false, error: "Es un apartado: usa “Lo usé” o “Liberar”" };
      if (rule.skipped_on) return { ok: false, error: "Ya está marcado como pagado" };
      if (rule.next_run > monthRange(todayISO().slice(0, 7)).end) {
        return { ok: false, error: "El próximo pago es de otro mes" };
      }
    }
    db.prepare("UPDATE recurring_rules SET skipped_on = ? WHERE id = ?").run(
      skipped ? rule.next_run : null,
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
    const removed = db
      .prepare("DELETE FROM recurring_rules WHERE id = ? AND managed IS NULL")
      .run(id);
    if (Number(removed.changes) === 0) {
      return {
        ok: false,
        error: "No se puede eliminar: la regla del sueldo se cambia en Ajustes. Puedes pausarla.",
      };
    }
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo eliminar" };
  }
}

/** Cierra el aviso de reglas de sueldo duplicadas. */
export async function dismissSalaryAdoptionNotice(): Promise<ActionResult> {
  try {
    setSetting(ADOPTION_NOTICE_KEY, "");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo cerrar el aviso" };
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
  skipped_on: string | null;
  paused_from: string | null;
  paused_until: string | null;
  active: number;
  auto_post: number;
  reserve: number;
};

export async function postDueRecurring(): Promise<
  ActionResult<{ posted: number; labels: string[] }>
> {
  const today = todayISO();
  // Se recorren también las de auto_post = 0: no se registran solas (es una
  // decisión del usuario), pero sí pasan las fechas marcadas o en pausa, para
  // que "Registrar ahora" no se quede trabado en una que no cuenta.
  const rules = db
    .prepare(
      "SELECT * FROM recurring_rules WHERE active = 1 AND reserve = 0 AND next_run <= ? ORDER BY next_run",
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
      `UPDATE recurring_rules SET next_run = ?, active = ?, skipped_on = ?,
         paused_from = ?, paused_until = ? WHERE id = ?`,
    );

    let count = 0;
    for (const rule of rules) {
      let next = rule.next_run;
      let guard = 0;
      while (next <= today && guard < 120) {
        // Marcada como pagada o en pausa: no se registra, pasa a la siguiente.
        const skip = isSkippedOn(rule, next);
        // Sin registro automático, se detiene en la primera que sí cuenta.
        if (!skip && !rule.auto_post) break;
        if (skip) {
          next = advanceRecurring(next, rule);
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
        next = advanceRecurring(next, rule);
        if (rule.end_date && next > rule.end_date) break;
        guard += 1;
      }
      const active = rule.end_date && next > rule.end_date ? 0 : rule.active;
      // La marca y la pausa se limpian cuando la regla ya las pasó.
      const skippedOn = rule.skipped_on && rule.skipped_on >= next ? rule.skipped_on : null;
      const rangeOver = rule.paused_until !== null && next > rule.paused_until;
      update.run(
        next,
        active,
        skippedOn,
        rangeOver ? null : rule.paused_from,
        rangeOver ? null : rule.paused_until,
        rule.id,
      );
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
  if (!rule.active) return { ok: false, error: "Está en pausa: actívalo primero" };
  if (rule.end_date && rule.next_run > rule.end_date) {
    return { ok: false, error: "Ya terminó: no le quedan pagos" };
  }
  if (isPausedOn(rule, rule.next_run)) {
    return { ok: false, error: "El próximo pago cae en la pausa" };
  }
  if (rule.skipped_on === rule.next_run) {
    return { ok: false, error: "El próximo pago ya está marcado como pagado" };
  }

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

    const next = advanceRecurring(rule.next_run, rule);
    // Si era el último antes del fin, la regla termina.
    db.prepare("UPDATE recurring_rules SET next_run = ?, active = ? WHERE id = ?").run(
      next,
      rule.end_date && next > rule.end_date ? 0 : 1,
      rule.id,
    );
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
 * Al abrir la app: asegura la regla del sueldo y registra todo lo vencido.
 * Lo que se registró vuelve como etiquetas para mostrarlo (no en silencio).
 */
export async function autoPostDue(): Promise<
  ActionResult<{ posted: number; labels: string[] }>
> {
  // Las tres partes corren siempre: que falle una no impide las otras. Si alguna
  // falla se devuelve el primer error, para que la app lo diga y reintente
  // (registrar lo vencido no repite lo que ya entró).
  let error: string | null = null;
  try {
    tx(() => ensureSalaryRule(db));
  } catch (cause) {
    console.error(cause);
    error = "No se pudo preparar la regla del sueldo";
  }
  const result = await postDueRecurring();
  if (!result.ok) error ??= result.error;
  let shareLabels: string[] = [];
  try {
    shareLabels = postAutoShares();
  } catch (cause) {
    console.error(cause);
    error ??= "No se pudieron registrar los abonos automáticos";
  }
  if (shareLabels.length > 0) revalidatePath("/", "layout");
  if (error) return { ok: false, error };
  const labels = [...(result.ok ? (result.data?.labels ?? []) : []), ...shareLabels];
  return { ok: true, data: { posted: labels.length, labels } };
}
