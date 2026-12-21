import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setToday } from "@/test/clock";
import { makeAccount, makeRule, setSettings } from "@/test/factories";

const { db } = await import("@/lib/db");
const { getCalendarData, getPlanningContext, getUpcomingEvents } = await import("@/lib/queries");

const INCOME = 500_000_000;
let account: number;

beforeEach(async () => {
  await resetDb();
  setToday("2026-12-20");
  account = makeAccount();
});

const salaryRule = (row: Record<string, string | number> = {}) =>
  makeRule({
    account_id: account, name: "Salario", type: "income", amount: INCOME, day_of_month: 30,
    start_date: "2026-12-30", managed: "salary", ...row,
  });
const configure = () =>
  setSettings({
    monthly_income: String(INCOME), salary_day: "30", salary_gross: "600000000", job_start_date: "2025-01-01",
  });
const kinds = (month: string) => getCalendarData(month).events.map((event) => [event.date, event.kind, event.amount]);

test("sin ingreso ni regla del sueldo no hay sueldo que proyectar", () => {
  // Antes se inventaba uno con el promedio y duplicaba el de una regla manual.
  makeRule({ account_id: account, name: "Sueldo pareja", type: "income", amount: 300_000_000, day_of_month: 5, start_date: "2027-01-05" });
  db.prepare("INSERT INTO transactions (date, type, amount, account_id) VALUES ('2026-11-05','income',300000000,?)").run(account);
  assert.deepEqual(kinds("2027-01"), [["2027-01-05", "income", 300_000_000]]);
  const planning = getPlanningContext();
  assert.equal(planning.nextSalaryDate, null);
  assert.equal(planning.salaryPaused, false);
  assert.equal(planning.monthlyIncomeByMonth, null);
});

test("B-3: otro ingreso con 'sueldo' en el nombre también sale en el calendario", () => {
  configure();
  salaryRule();
  makeRule({ account_id: account, name: "Sueldo pareja", type: "income", amount: 300_000_000, day_of_month: 5, start_date: "2027-01-05" });
  assert.deepEqual(kinds("2027-01"), [
    ["2027-01-05", "income", 300_000_000],
    ["2027-01-30", "salary", INCOME],
  ]);
  assert.equal(getPlanningContext().monthlyIncomeByMonth?.[1], INCOME + 300_000_000);
});

test("con el ingreso configurado y sin regla, el sueldo se genera desde Ajustes", () => {
  configure();
  assert.deepEqual(kinds("2027-01"), [["2027-01-30", "salary", INCOME]]);
  assert.equal(getPlanningContext().nextSalaryDate, "2026-12-30");
});

test("A-1: el sueldo en pausa desaparece de todas las pantallas a la vez", () => {
  configure();
  const id = salaryRule();
  const active = getPlanningContext();
  assert.equal(active.nextSalaryDate, "2026-12-30");
  assert.equal(active.monthlyIncome, INCOME);
  assert.ok(active.cashflow.some((event) => event.label.startsWith("Prima")));

  db.prepare("UPDATE recurring_rules SET active = 0 WHERE id = ?").run(id);
  const paused = getPlanningContext();
  assert.equal(paused.salaryPaused, true);
  assert.equal(paused.nextSalaryDate, null);
  assert.equal(paused.nextSalaryAfterToday, null);
  assert.equal(paused.freeThisMonth, active.freeThisMonth - INCOME);
  assert.deepEqual(new Set(paused.monthlyIncomeByMonth), new Set([0]));
  assert.deepEqual(paused.cashflow, []);
  assert.deepEqual(kinds("2027-01"), []);
  assert.deepEqual(getUpcomingEvents(35), []);
});

test("el mes en curso cuenta el sueldo que ya se registró", () => {
  configure();
  const id = salaryRule({ day_of_month: 15, start_date: "2026-01-15", next_run: "2027-01-15" });
  db.prepare(
    "INSERT INTO transactions (date, type, amount, account_id, recurring_id) VALUES ('2026-12-15','income',?,?,?)",
  ).run(INCOME, account, id);
  const { monthlyIncomeByMonth } = getPlanningContext();
  assert.equal(monthlyIncomeByMonth?.length, 24);
  assert.deepEqual(monthlyIncomeByMonth?.slice(0, 3), [INCOME, INCOME, INCOME]);
});
