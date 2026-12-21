import { TEST_DB_PATH, resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";
import { setToday } from "@/test/clock";
import { makeAccount, makeCard, makeDebt, makeFamilyEntry, makeMember, makeRule, setSettings } from "@/test/factories";
import { mockNextCache } from "@/test/next-cache";

mockNextCache();
const { db, DB_PATH, initDatabase } = await import("@/lib/db");
const { getSetting } = await import("@/lib/queries");
const { todayISO } = await import("@/lib/finance/dates");
const { updateSettings } = await import("@/lib/actions/settings");
const { autoPostDue } = await import("@/lib/actions/recurring");

beforeEach(resetDb);

const count = (table: string) =>
  Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);

test("los tests usan la base temporal, no la real", () => {
  assert.equal(DB_PATH, TEST_DB_PATH);
});

test("una action corre completa fuera de Next", async () => {
  assert.deepEqual(await updateSettings({ profile_name: "Prueba" }), { ok: true });
  assert.equal(getSetting("profile_name"), "Prueba");
});

test("una action que depende de hoy usa el reloj fijo", async () => {
  setToday("2026-12-20");
  assert.equal(todayISO(), "2026-12-20");
  makeRule({ account_id: makeAccount(), start_date: "2026-12-20", day_of_month: 20 });
  makeRule({ account_id: makeAccount(), start_date: "2026-12-21", day_of_month: 21 });

  const result = await autoPostDue();

  assert.equal(result.ok, true);
  assert.equal(count("transactions"), 1);
  setToday("2027-01-05");
  assert.equal(todayISO(), "2027-01-05");
});

test("resetDb vacía los datos y vuelve a los ajustes por defecto", async () => {
  const member = makeMember();
  makeFamilyEntry({ member_id: member });
  makeDebt({ account_id: makeCard() });
  setSettings({ salary_day: "15" });

  await resetDb();

  for (const table of ["accounts", "debts", "family_members", "family_entries"]) {
    assert.equal(count(table), 0, table);
  }
  assert.equal(getSetting("salary_day"), "30");
  assert.ok(count("categories") > 0);
  const { foreign_keys } = db.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number };
  assert.equal(foreign_keys, 1);
});

test("initDatabase arma una base en memoria y se puede repetir", () => {
  const memory = new DatabaseSync(":memory:");
  initDatabase(memory);
  initDatabase(memory);
  const { n } = memory.prepare("SELECT COUNT(*) AS n FROM settings").get() as { n: number };
  assert.ok(n > 0);
  memory.close();
});
