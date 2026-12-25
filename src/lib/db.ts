import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migratePaymentDates } from "@/lib/migrations/payment-dates";
import { ensureSalaryRule } from "@/lib/salary-rules";

const DB_PATH =
  process.env.FINANZAS_DB ?? path.join(process.cwd(), "data", "finanzas.db");

type GlobalWithDb = typeof globalThis & {
  __finanzasDb?: DatabaseSync;
};

const globalWithDb = globalThis as GlobalWithDb;

/** ¿El error es otro proceso con la base tomada? */
export function isBusyError(error: unknown): boolean {
  return error instanceof Error && /database is locked|SQLITE_BUSY/i.test(error.message);
}

/** Espera sin async: abrir la base es síncrono porque `db` se exporta ya lista. */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Corre `step` y, si otro proceso tiene la base tomada, lo reintenta unas veces.
 * `busy_timeout` cubre casi todo, pero SQLite devuelve BUSY sin esperar en
 * algunos casos (p. ej. al pasar a WAL o recuperar el índice del WAL), y en
 * `pnpm build` 15 procesos abren la base a la vez.
 */
export function withBusyRetry<T>(step: () => T, attempts = 6, waitMs = 250): T {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return step();
    } catch (error) {
      if (!isBusyError(error) || attempt >= attempts) throw error;
      sleepSync(waitMs * attempt);
    }
  }
}

function createConnection(): DatabaseSync {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const database = new DatabaseSync(DB_PATH);
  // Los pragmas van FUERA de la transacción: journal_mode no cambia el modo si
  // se ejecuta dentro de una. busy_timeout va primero: pasar una base a WAL
  // necesita un lock, y en `pnpm build` 15 procesos la abren a la vez.
  database.exec("PRAGMA busy_timeout = 5000;");
  withBusyRetry(() => database.exec("PRAGMA journal_mode = WAL;"));
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec("PRAGMA synchronous = NORMAL;");
  // initDatabase deshace todo si falla, así que reintentarla es seguro.
  withBusyRetry(() => initDatabase(database));
  return database;
}

/** Esquema, migraciones y datos por defecto. Sirve para una base nueva o vieja. */
export function initDatabase(database: DatabaseSync): void {
  const schemaPath = path.join(process.cwd(), "src", "db", "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf8");

  // Armar la base (esquema + migraciones + datos por defecto) en UNA
  // transacción inmediata. `pnpm build` abre 15 workers y cada uno ejecuta esto
  // al importar el módulo: con un `BEGIN` diferido, el primero que lee y luego
  // escribe pierde contra el lock de otro proceso y la compilación muere con un
  // error ilegible. Inmediata + busy_timeout es reintentable.
  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec(schema);
    migrate(database);
    seedDefaults(database);
    database.exec("COMMIT");
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
      // Si el fallo fue el COMMIT, ya no hay transacción que deshacer.
    }
    throw error;
  }
}

function hasColumn(database: DatabaseSync, table: string, column: string): boolean {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{
    name: string;
  }>;
  return columns.some((item) => item.name === column);
}

/** Un dato raro en las reglas no puede impedir que la app arranque. */
function adoptSalaryRules(database: DatabaseSync): void {
  database.exec("SAVEPOINT salary_rules");
  try {
    const { adopted, paused } = ensureSalaryRule(database);
    if (adopted.length > 0) {
      console.log(
        `Regla del sueldo: adoptadas [${adopted.join(", ")}], duplicadas en pausa [${paused.join(", ")}]`,
      );
    }
  } catch (error) {
    // Se reintenta sola al abrir la app (autoPostDue).
    database.exec("ROLLBACK TO salary_rules");
    console.error("No se pudo adoptar la regla del sueldo", error);
  }
  database.exec("RELEASE salary_rules");
}

/** Agrega columnas nuevas a bases de datos que ya existían. */
function migrate(database: DatabaseSync) {
  const additions: Array<[table: string, column: string, definition: string]> = [
    ["accounts", "unmodeled_other", "INTEGER NOT NULL DEFAULT 0"],
    ["recurring_rules", "skipped_on", "TEXT"],
    ["recurring_rules", "paused_from", "TEXT"],
    ["recurring_rules", "paused_until", "TEXT"],
    ["recurring_rules", "reserve", "INTEGER NOT NULL DEFAULT 0"],
    ["debts", "payment_day", "INTEGER"],
    ["debts", "first_payment_date", "TEXT"],
    ["debts", "account_balance_mode", "TEXT NOT NULL DEFAULT 'auto'"],
    ["wishlist_items", "payment_method", "TEXT NOT NULL DEFAULT 'cash'"],
    ["wishlist_items", "installments", "INTEGER NOT NULL DEFAULT 1"],
    ["transactions", "counted", "INTEGER NOT NULL DEFAULT 1"],
    ["transactions", "origin", "TEXT NOT NULL DEFAULT 'app'"],
    ["family_entries", "account_id", "INTEGER REFERENCES accounts(id) ON DELETE SET NULL"],
    ["family_entries", "transaction_id", "INTEGER REFERENCES transactions(id) ON DELETE SET NULL"],
    ["family_entries", "counted_in_account", "INTEGER NOT NULL DEFAULT 0"],
    ["wishlist_items", "purchased_debt_id", "INTEGER REFERENCES debts(id) ON DELETE SET NULL"],
    ["transactions", "payment_batch_id", "INTEGER REFERENCES debt_payment_batches(id) ON DELETE CASCADE"],
    ["debt_share_payments", "batch_id", "INTEGER REFERENCES debt_payment_batches(id) ON DELETE CASCADE"],
    ["transactions", "family_entry_id", "INTEGER REFERENCES family_entries(id) ON DELETE SET NULL"],
    ["debt_shares", "pay_mode", "TEXT NOT NULL DEFAULT 'manual'"],
    ["debt_shares", "auto_since", "TEXT"],
    ["debt_share_payments", "due_date", "TEXT"],
    ["debt_share_payments", "card_transaction_id", "INTEGER REFERENCES transactions(id) ON DELETE SET NULL"],
  ];

  // "Ya pagué" marcaba un mes; ahora marca una fecha. Solo se conserva si era
  // la próxima ocurrencia: en las semanales ese mes saltaba varias, y ahora no.
  if (hasColumn(database, "recurring_rules", "skipped_month")) {
    database.exec(`
      ALTER TABLE recurring_rules RENAME COLUMN skipped_month TO skipped_on;
      UPDATE recurring_rules
        SET skipped_on = CASE WHEN substr(next_run, 1, 7) = skipped_on THEN next_run END;
    `);
  }

  for (const [table, column, definition] of additions) {
    if (!hasColumn(database, table, column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  // Antes la app reconocía el sueldo por el nombre; ahora la regla va marcada.
  if (!hasColumn(database, "recurring_rules", "managed")) {
    database.exec(
      "ALTER TABLE recurring_rules ADD COLUMN managed TEXT CHECK (managed IN ('salary', 'salary_2'))",
    );
    adoptSalaryRules(database);
  }
  database.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_recurring_managed
     ON recurring_rules (managed) WHERE managed IS NOT NULL`,
  );

  // Los abonos viejos no decían cómo llegó la plata: se deduce de la cuenta.
  const paymentColumns = database
    .prepare("PRAGMA table_info(debt_share_payments)")
    .all() as unknown as Array<{ name: string }>;
  if (!paymentColumns.some((item) => item.name === "method")) {
    database.exec(`
      ALTER TABLE debt_share_payments ADD COLUMN method TEXT NOT NULL DEFAULT 'direct';
      UPDATE debt_share_payments SET method = 'prior' WHERE account_id IS NULL;
      UPDATE debt_share_payments SET method = 'account'
        WHERE account_id IS NOT NULL AND account_id <> COALESCE((
          SELECT COALESCE(s.account_id, d.account_id) FROM debt_shares s
          LEFT JOIN debts d ON d.id = s.debt_id
          WHERE s.id = debt_share_payments.share_id
        ), account_id);
    `);
  }

  // `debt_paid_marks` pasó de "fila pagada" (PK deuda+fecha) a "cuánto pagaste
  // de esa fila": sin el monto, marcar tu mitad de una deuda compartida daba
  // por pagada también la del otro. Hay que recrear la tabla porque SQLite no
  // puede cambiar la llave primaria.
  const markColumns = database
    .prepare("PRAGMA table_info(debt_paid_marks)")
    .all() as unknown as Array<{ name: string }>;
  if (!markColumns.some((item) => item.name === "paid_amount")) {
    database.exec(`
      DROP INDEX IF EXISTS idx_debt_paid_marks_debt;
      ALTER TABLE debt_paid_marks RENAME TO debt_paid_marks_old;
      CREATE TABLE debt_paid_marks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        debt_id INTEGER NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
        due_date TEXT NOT NULL,
        batch_id INTEGER REFERENCES debt_payment_batches(id) ON DELETE CASCADE,
        paid_amount INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO debt_paid_marks (debt_id, due_date, batch_id, paid_amount)
        SELECT debt_id, due_date, batch_id, 0 FROM debt_paid_marks_old;
      DROP TABLE debt_paid_marks_old;
      CREATE INDEX idx_debt_paid_marks_debt ON debt_paid_marks (debt_id);
    `);
  }

  // Columna de una versión previa, reemplazada por account_balance_mode.
  const debtColumns = database
    .prepare("PRAGMA table_info(debts)")
    .all() as unknown as Array<{ name: string }>;
  if (debtColumns.some((item) => item.name === "included_in_account")) {
    database.exec("ALTER TABLE debts DROP COLUMN included_in_account");
  }

  // Las cuotas desde la segunda caen en el día de pago, no en el de la primera.
  const dates = migratePaymentDates(database);
  if (dates && (dates.moved > 0 || dates.failed.length > 0)) {
    console.log(
      `Fechas de cuota: ${dates.moved} registros movidos; deudas con error [${dates.failed.join(", ")}]`,
    );
  }
}

const DEFAULT_CATEGORIES: Array<{
  name: string;
  kind: "income" | "expense";
  color: string;
  icon: string;
}> = [
  { name: "Salario", kind: "income", color: "#34d399", icon: "Briefcase" },
  { name: "Honorarios", kind: "income", color: "#22d3ee", icon: "Laptop" },
  { name: "Arriendos", kind: "income", color: "#a3e635", icon: "Home" },
  { name: "Rendimientos", kind: "income", color: "#2dd4bf", icon: "TrendingUp" },
  { name: "Otros ingresos", kind: "income", color: "#94a3b8", icon: "CircleEllipsis" },
  { name: "Vivienda", kind: "expense", color: "#f97316", icon: "Home" },
  { name: "Servicios", kind: "expense", color: "#f59e0b", icon: "Zap" },
  { name: "Mercado", kind: "expense", color: "#84cc16", icon: "ShoppingBasket" },
  { name: "Restaurantes", kind: "expense", color: "#fb923c", icon: "UtensilsCrossed" },
  { name: "Transporte", kind: "expense", color: "#38bdf8", icon: "Car" },
  { name: "Salud", kind: "expense", color: "#f472b6", icon: "HeartPulse" },
  { name: "Educación", kind: "expense", color: "#818cf8", icon: "GraduationCap" },
  { name: "Ocio", kind: "expense", color: "#c084fc", icon: "Gamepad2" },
  { name: "Suscripciones", kind: "expense", color: "#e879f9", icon: "Repeat" },
  { name: "Compras", kind: "expense", color: "#f43f5e", icon: "ShoppingBag" },
  { name: "Familia", kind: "expense", color: "#fbbf24", icon: "Users" },
  { name: "Deudas", kind: "expense", color: "#ef4444", icon: "CreditCard" },
  { name: "Mascotas", kind: "expense", color: "#2dd4bf", icon: "PawPrint" },
  { name: "Otros", kind: "expense", color: "#94a3b8", icon: "CircleEllipsis" },
];

export function seedDefaults(database: DatabaseSync) {
  const defaults: Record<string, string> = {
    profile_name: "",
    currency: "COP",
    locale: "es-CO",
    monthly_income: "0",
    dti_limit: "30",
    emergency_months: "3",
    // Fechas de nómina: día principal y segundo pago opcional (quincenal).
    salary_day: "30",
    salary_day_2: "",
    // Sueldo y aportes (montos en centavos, porcentajes como texto).
    salary_gross: "0",
    salary_health_pct: "4",
    salary_pension_pct: "4",
    salary_solidarity_pct: "auto",
    salary_other_deductions: "0",
    salary_extra_annual: "0",
    salary_auxiliaries: "0",
    job_start_date: "",
    // Renta (año gravable 2026): UVT $52.374 y SMMLV $1.750.905.
    tax_uvt: "5237400",
    tax_smmlv: "175090500",
    tax_income_uvt: "1400",
    tax_assets_uvt: "4500",
    tax_consumption_uvt: "1400",
    tax_other_assets: "0",
    tax_deductions: "0",
    tax_salary_growth: "5",
    tax_uvt_growth: "5",
    api_token: randomBytes(24).toString("hex"),
    telegram_chat_id: "",
    onboarded: "0",
  };

  const insertSetting = database.prepare(
    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
  );
  for (const [key, value] of Object.entries(defaults)) {
    insertSetting.run(key, value);
  }

  const count = database
    .prepare("SELECT COUNT(*) AS n FROM categories")
    .get() as { n: number };

  if (Number(count.n) === 0) {
    const insertCategory = database.prepare(
      "INSERT OR IGNORE INTO categories (name, kind, color, icon) VALUES (?, ?, ?, ?)",
    );
    for (const category of DEFAULT_CATEGORIES) {
      insertCategory.run(category.name, category.kind, category.color, category.icon);
    }
  }
}

export const db: DatabaseSync =
  globalWithDb.__finanzasDb ?? (globalWithDb.__finanzasDb = createConnection());

/**
 * Transacción sobre la conexión compartida.
 * - `IMMEDIATE`: toma el lock de escritura al empezar. Con un `BEGIN` normal,
 *   si otro proceso (el bot) comenta mientras tú lees, la transacción se
 *   invalida de golpe y `busy_timeout` no alcanza a reintentar.
 * - Reentrante: un `BEGIN` anidado lanza, y el `ROLLBACK` del llamador interno
 *   tiraría los writes ya exitosos del llamador externo.
 * - El `ROLLBACK` fallido no tapa el error original, y el contador se limpia
 *   siempre: si se desincroniza, la transacción queda abierta en la conexión
 *   compartida y toda petición posterior leería dentro de ese snapshot.
 */
let txDepth = 0;

export function tx<T>(fn: () => T): T {
  if (txDepth > 0) {
    txDepth += 1;
    try {
      return fn();
    } finally {
      txDepth -= 1;
    }
  }
  db.exec("BEGIN IMMEDIATE");
  txDepth = 1;
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // El fallo vino del COMMIT: ya no hay transacción que deshacer.
    }
    throw error;
  } finally {
    txDepth = 0;
  }
}

export function lastId(result: { lastInsertRowid: number | bigint }): number {
  return Number(result.lastInsertRowid);
}

export { DB_PATH };
