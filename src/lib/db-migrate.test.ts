import "@/test/db";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { setToday } from "@/test/clock";

const { initDatabase } = await import("@/lib/db");

setToday("2026-12-20");
const log = console.log;
console.log = () => {};
after(() => { console.log = log; });

type OldRule = { name: string; day: number; next?: string; active?: number; category?: string; amount?: number };

/** Una base de antes de `managed`, con sus reglas, llevada a la versión actual. */
function migrated(rules: OldRule[], settings: Record<string, string> = {}) {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  initDatabase(database);
  database.exec("DROP INDEX idx_recurring_managed; ALTER TABLE recurring_rules DROP COLUMN managed");
  database.exec("INSERT INTO accounts (id, name, type) VALUES (1, 'Banco', 'bank')");
  const values = { monthly_income: "500000000", salary_day: "30", ...settings };
  for (const [key, value] of Object.entries(values)) {
    database.prepare("UPDATE settings SET value = ? WHERE key = ?").run(value, key);
  }
  for (const rule of rules) {
    const next = rule.next ?? `2027-01-${String(rule.day).padStart(2, "0")}`;
    database
      .prepare(
        `INSERT INTO recurring_rules
          (name, type, amount, account_id, category_id, frequency, day_of_month, start_date, next_run, active)
         VALUES (?, 'income', ?, 1, (SELECT id FROM categories WHERE name = ?), 'monthly', ?, ?, ?, ?)`,
      )
      .run(rule.name, rule.amount ?? 500_000_000, rule.category ?? "Otros ingresos", rule.day, next, next, rule.active ?? 1);
  }
  initDatabase(database);
  const rows = database
    .prepare("SELECT name, managed, amount, day_of_month AS day, active FROM recurring_rules ORDER BY id")
    .all() as Array<{ name: string; managed: string | null; amount: number; day: number; active: number }>;
  const notice = database
    .prepare("SELECT value FROM settings WHERE key = 'salary_adoption_paused'")
    .get() as { value: string } | undefined;
  return { database, rows: rows.map((row) => ({ ...row })), notice: notice?.value ?? "" };
}

const summary = (rows: ReturnType<typeof migrated>["rows"]) =>
  rows.map((row) => [row.name, row.managed, row.active]);

test("la regla Salario se adopta y toma el día y el monto de Ajustes", () => {
  const { rows, notice } = migrated([{ name: "Salario", day: 15, amount: 400_000_000 }]);
  assert.deepEqual(rows, [{ name: "Salario", managed: "salary", amount: 500_000_000, day: 30, active: 1 }]);
  assert.equal(notice, "");
});

test("una regla con otro nombre se adopta por su categoría", () => {
  const { rows } = migrated([{ name: "Pago empresa", day: 30, category: "Salario" }]);
  assert.deepEqual(summary(rows), [["Pago empresa", "salary", 1]]);
});

test("gana la activa aunque la pausada tenga el día correcto", () => {
  const { rows, notice } = migrated([
    { name: "Salario", day: 30, active: 0 },
    { name: "Salario", day: 15 },
  ]);
  assert.deepEqual(summary(rows), [["Salario", null, 0], ["Salario", "salary", 1]]);
  assert.equal(notice, "");
});

test("de dos activas queda la del día de Ajustes y la otra se pausa con aviso", () => {
  const { rows, notice } = migrated([
    { name: "Salario", day: 15 },
    { name: "Salario", day: 30 },
  ]);
  assert.deepEqual(summary(rows), [["Salario", null, 0], ["Salario", "salary", 1]]);
  assert.equal(notice, "1");
});

test("otros ingresos con 'sueldo' en el nombre no se tocan", () => {
  const { rows, notice } = migrated([
    { name: "Sueldo pareja", day: 5, amount: 300_000_000 },
    { name: "Salario", day: 30, active: 0 },
  ]);
  assert.deepEqual(rows[0], { name: "Sueldo pareja", managed: null, amount: 300_000_000, day: 5, active: 1 });
  assert.deepEqual(summary(rows)[1], ["Salario", "salary", 0], "la pausa del usuario se respeta");
  assert.equal(notice, "");
});

test("con segundo pago, una sola Salario se parte en dos y no se toma la de la pareja", () => {
  const { rows } = migrated(
    [{ name: "Salario", day: 30 }, { name: "Sueldo pareja", day: 5 }],
    { salary_day_2: "15" },
  );
  assert.deepEqual(rows.map((row) => [row.name, row.managed, row.amount]), [
    ["Salario", "salary", 250_000_000],
    ["Sueldo pareja", null, 500_000_000],
    ["Salario (2º pago)", "salary_2", 250_000_000],
  ]);
});

test("sin ingreso configurado no cambia nada", () => {
  const { rows } = migrated([{ name: "Salario", day: 15 }], { monthly_income: "0" });
  assert.deepEqual(rows, [{ name: "Salario", managed: null, amount: 500_000_000, day: 15, active: 1 }]);
});

test("la base no acepta dos sueldos en el mismo cupo ni un cupo desconocido", () => {
  const { database } = migrated([{ name: "Salario", day: 30 }, { name: "Otra", day: 1 }]);
  const mark = (value: string) =>
    database.prepare("UPDATE recurring_rules SET managed = ? WHERE id = 2").run(value);
  assert.throws(() => mark("salary"), /UNIQUE/);
  assert.throws(() => mark("bono"), /CHECK/);
});

test("volver a arrancar no repite la adopción", () => {
  const { database } = migrated([{ name: "Salario", day: 30 }]);
  const before = database.prepare("SELECT * FROM recurring_rules").all();
  initDatabase(database);
  assert.deepEqual(database.prepare("SELECT * FROM recurring_rules").all(), before);
});

test("“Ya pagué” por mes pasa a ser la fecha del próximo pago, si era de ese mes", () => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  initDatabase(database);
  database.exec(`
    ALTER TABLE recurring_rules DROP COLUMN paused_from;
    ALTER TABLE recurring_rules DROP COLUMN paused_until;
    ALTER TABLE recurring_rules RENAME COLUMN skipped_on TO skipped_month;
    INSERT INTO accounts (id, name, type) VALUES (1, 'Banco', 'bank');
  `);
  const insert = database.prepare(
    `INSERT INTO recurring_rules (name, type, amount, account_id, frequency, start_date, next_run, skipped_month)
     VALUES (?, 'expense', 100, 1, 'monthly', '2026-11-01', ?, ?)`,
  );
  insert.run("Mismo mes", "2026-12-28", "2026-12");
  insert.run("Otro mes", "2027-01-05", "2026-12");
  insert.run("Sin marca", "2026-12-28", null);
  initDatabase(database);
  const read = () =>
    database.prepare("SELECT name, skipped_on, paused_from FROM recurring_rules ORDER BY id").all()
      .map((row) => ({ ...row }));
  assert.deepEqual(read(), [
    { name: "Mismo mes", skipped_on: "2026-12-28", paused_from: null },
    { name: "Otro mes", skipped_on: null, paused_from: null },
    { name: "Sin marca", skipped_on: null, paused_from: null },
  ]);
  initDatabase(database);
  const columns = database.prepare("PRAGMA table_info(recurring_rules)").all().map((c) => c.name);
  assert.equal(columns.includes("skipped_month"), false);
  assert.equal(read()[0].skipped_on, "2026-12-28");
});

test("abrir la base reintenta si otro proceso la tiene tomada, y se rinde si sigue así", async () => {
  const { withBusyRetry } = await import("@/lib/db");
  let calls = 0;
  const value = withBusyRetry(() => {
    calls += 1;
    if (calls < 3) throw new Error("database is locked");
    return "ok";
  }, 6, 1);
  assert.deepEqual([value, calls], ["ok", 3]);

  calls = 0;
  assert.throws(() => withBusyRetry(() => { calls += 1; throw new Error("database is locked"); }, 3, 1), /locked/);
  assert.equal(calls, 3);
  assert.throws(() => withBusyRetry(() => { throw new Error("no such table: x"); }, 3, 1), /no such table/);
});
