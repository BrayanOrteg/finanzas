/**
 * La regla del sueldo que gestiona la app (`recurring_rules.managed`).
 *
 * Ajustes manda sobre el monto y el día; la regla registra el movimiento real y
 * se puede pausar como cualquier otra. Hay como máximo una por cupo: 'salary' y,
 * si te pagan dos veces al mes, 'salary_2'.
 *
 * Este módulo corre dentro de `migrate()`, cuando la conexión global todavía no
 * existe: no puede importar `@/lib/db` ni `@/lib/queries`. Recibe la conexión y
 * no abre transacciones; las abre quien llama.
 */
import type { DatabaseSync } from "node:sqlite";
import { clampDayOfMonth, firstOccurrenceFrom, todayISO } from "@/lib/finance/dates";
import type { Settings } from "@/lib/types";

type Slot = "salary" | "salary_2";

/** Nombres con los que la app crea sus reglas: solo esos duplicados se pausan. */
const APP_NAMES: Record<Slot, string> = {
  salary: "Salario",
  salary_2: "Salario (2º pago)",
};

/** Reglas duplicadas que la app pausó, para avisar en Recurrentes. */
export const ADOPTION_NOTICE_KEY = "salary_adoption_paused";
/** Reglas que la app pausó al quedar el ingreso en cero, para reactivarlas. */
export const SYNC_PAUSED_KEY = "salary_paused_by_sync";

type SalaryConfig = { amount: number; slots: Array<{ slot: Slot; day: number }> };

function salaryConfig(settings: Settings): SalaryConfig | null {
  // monthly_income ya trae los auxilios: settings-view lo guarda como neto +
  // auxilios cuando usas el bloque de sueldo. Sumarlos aquí los contaría dos veces.
  const income = Number(settings.monthly_income || 0);
  const day = Number(settings.salary_day || 0);
  const day2 = Number(settings.salary_day_2 || 0);
  if (income <= 0 || !day) return null;
  const slots: SalaryConfig["slots"] = [{ slot: "salary", day }];
  if (day2) slots.push({ slot: "salary_2", day: day2 });
  return { amount: Math.floor(income / slots.length), slots };
}

function readSettings(database: DatabaseSync): Settings {
  const rows = database.prepare("SELECT key, value FROM settings").all() as Array<{
    key: string;
    value: string;
  }>;
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

function writeSetting(database: DatabaseSync, key: string, value: string): void {
  database
    .prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, value);
}

/** Lista de ids guardada como texto en un ajuste ("3,8"). */
export function parseIds(value: string | undefined): number[] {
  return (value ?? "").split(",").map(Number).filter((id) => id > 0);
}

function managedId(database: DatabaseSync, slot: Slot): number | undefined {
  const row = database.prepare("SELECT id FROM recurring_rules WHERE managed = ?").get(slot) as
    | { id: number }
    | undefined;
  return row?.id;
}

const CANDIDATE_SQL = `type = 'income' AND managed IS NULL
  AND (name LIKE '%salario%' OR name LIKE '%sueldo%'
       OR name LIKE '%nomina%' OR name LIKE '%nómina%'
       OR category_id = (SELECT id FROM categories WHERE name = 'Salario' AND kind = 'income'))`;

/**
 * Regla existente que debe ocupar un cupo.
 *
 * El nombre exacto va primero para no tomar "Sueldo pareja" si la app ya creó la
 * suya. "Activa" va antes que el día: si no, ganaría una pausada con el día
 * correcto y se pausaría la que sí registra el sueldo.
 */
function findCandidate(database: DatabaseSync, slot: Slot, day: number): number | undefined {
  const row = database
    .prepare(
      `SELECT id FROM recurring_rules
       WHERE ${CANDIDATE_SQL}
         AND (? = 'salary' OR name = ? OR day_of_month = ?)
       ORDER BY name = ? DESC, active DESC, day_of_month IS ? DESC, id
       LIMIT 1`,
    )
    .get(slot, APP_NAMES[slot], day, APP_NAMES[slot], day) as { id: number } | undefined;
  return row?.id;
}

function createRule(
  database: DatabaseSync,
  slot: Slot,
  amount: number,
  day: number,
  today: string,
): number | undefined {
  // Con dos pagos, el segundo entra a la misma cuenta que el primero.
  const account = database
    .prepare(
      `SELECT id FROM accounts
       WHERE archived = 0 AND type IN ('cash','bank','savings')
       ORDER BY id = (SELECT account_id FROM recurring_rules WHERE managed = 'salary') DESC,
                CASE type WHEN 'cash' THEN 1 WHEN 'bank' THEN 2 ELSE 3 END, name
       LIMIT 1`,
    )
    .get() as { id: number } | undefined;
  if (!account) return undefined;

  const start = clampDayOfMonth(`${today.slice(0, 7)}-01`, day);
  const nextRun = firstOccurrenceFrom(start, today, {
    frequency: "monthly",
    interval_count: 1,
    day_of_month: day,
  });
  const result = database
    .prepare(
      `INSERT INTO recurring_rules
        (name, type, amount, account_id, category_id, frequency, interval_count,
         day_of_month, start_date, next_run, active, auto_post, managed)
       VALUES (?, 'income', ?, ?,
         (SELECT id FROM categories WHERE name = 'Salario' AND kind = 'income'),
         'monthly', 1, ?, ?, ?, 1, 1, ?)`,
    )
    .run(APP_NAMES[slot], amount, account.id, day, start, nextRun, slot);
  return Number(result.lastInsertRowid);
}

/** Pone en la regla el monto y el día de Ajustes. No cambia si está pausada. */
function alignSalaryRule(
  database: DatabaseSync,
  id: number,
  amount: number,
  day: number,
  today: string,
): void {
  const { next_run: current } = database
    .prepare("SELECT next_run FROM recurring_rules WHERE id = ?")
    .get(id) as { next_run: string };
  // Si el día nuevo ya pasó, el pago pendiente conserva su fecha y el cambio
  // rige desde el siguiente: nunca se registra un sueldo con fecha pasada ni se
  // salta un mes.
  const moved = clampDayOfMonth(current, day);
  database
    .prepare(
      `UPDATE recurring_rules
       SET amount = ?, day_of_month = ?, frequency = 'monthly', interval_count = 1,
           reserve = 0, next_run = ?
       WHERE id = ?`,
    )
    .run(amount, day, moved >= today ? moved : current, id);
}

/**
 * Asegura una regla por cada pago configurado: adopta la que ya exista y, si no
 * hay, la crea. Una regla pausada cuenta como existente: si no, pausar el sueldo
 * haría aparecer otra al día siguiente.
 */
export function ensureSalaryRule(database: DatabaseSync): { adopted: number[]; paused: number[] } {
  const config = salaryConfig(readSettings(database));
  const summary = { adopted: [] as number[], paused: [] as number[] };
  if (!config) return summary;
  const missing = config.slots.filter(({ slot }) => !managedId(database, slot));
  if (missing.length === 0) return summary;

  const today = todayISO();
  for (const { slot, day } of missing) {
    const candidate = findCandidate(database, slot, day);
    if (candidate) {
      database.prepare("UPDATE recurring_rules SET managed = ? WHERE id = ?").run(slot, candidate);
      summary.adopted.push(candidate);
    } else {
      createRule(database, slot, config.amount, day, today);
    }
  }
  if (!managedId(database, "salary")) return summary; // Sin cuentas todavía.

  // Todas, no solo las nuevas: agregar un segundo pago parte el monto del primero.
  for (const { slot, day } of config.slots) {
    const id = managedId(database, slot);
    if (id) alignSalaryRule(database, id, config.amount, day, today);
  }

  // Duplicados que creó la app cuando el sueldo estaba pausado. Otros ingresos
  // con "sueldo" en el nombre son del usuario y no se tocan.
  const duplicates = database
    .prepare(
      `SELECT id FROM recurring_rules
       WHERE type = 'income' AND managed IS NULL AND active = 1 AND name IN (?, ?)`,
    )
    .all(APP_NAMES.salary, APP_NAMES.salary_2) as Array<{ id: number }>;
  if (duplicates.length > 0) {
    summary.paused = duplicates.map((row) => row.id);
    const pause = database.prepare("UPDATE recurring_rules SET active = 0 WHERE id = ?");
    for (const id of summary.paused) pause.run(id);
    writeSetting(database, ADOPTION_NOTICE_KEY, summary.paused.join(","));
  }
  return summary;
}

/** Lleva a las reglas del sueldo un cambio de ingreso o de día en Ajustes. */
export function syncSalaryRules(
  database: DatabaseSync,
  previous: Settings,
  next: Settings,
): void {
  const changed = ["monthly_income", "salary_day", "salary_day_2"].some(
    (key) => (previous[key] ?? "") !== (next[key] ?? ""),
  );
  if (!changed) return;
  const config = salaryConfig(next);

  if (!config) {
    const active = database
      .prepare("SELECT id FROM recurring_rules WHERE managed IS NOT NULL AND active = 1")
      .all() as Array<{ id: number }>;
    if (active.length === 0) return;
    database.exec("UPDATE recurring_rules SET active = 0 WHERE managed IS NOT NULL");
    writeSetting(database, SYNC_PAUSED_KEY, active.map((row) => row.id).join(","));
    return;
  }

  const today = todayISO();
  // Solo las que pausó este mismo sincronizado: una pausa del usuario se respeta.
  for (const id of parseIds(next[SYNC_PAUSED_KEY])) {
    const rule = database
      .prepare("SELECT next_run, day_of_month FROM recurring_rules WHERE id = ? AND managed IS NOT NULL")
      .get(id) as { next_run: string; day_of_month: number | null } | undefined;
    if (!rule) continue;
    const nextRun = firstOccurrenceFrom(rule.next_run, today, {
      frequency: "monthly",
      interval_count: 1,
      day_of_month: rule.day_of_month,
    });
    database
      .prepare("UPDATE recurring_rules SET active = 1, next_run = ? WHERE id = ?")
      .run(nextRun, id);
  }
  if (next[SYNC_PAUSED_KEY]) writeSetting(database, SYNC_PAUSED_KEY, "");

  if (config.slots.length === 1) {
    // Los movimientos que ya registró se conservan, sin regla.
    database.exec("DELETE FROM recurring_rules WHERE managed = 'salary_2'");
  }
  ensureSalaryRule(database);
  for (const { slot, day } of config.slots) {
    const id = managedId(database, slot);
    if (id) alignSalaryRule(database, id, config.amount, day, today);
  }
}
