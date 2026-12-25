import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setToday } from "@/test/clock";
import { makeAccount, makeRule, setSettings } from "@/test/factories";
import { mockNextCache } from "@/test/next-cache";

mockNextCache();
const { db } = await import("@/lib/db");
const { updateSettings } = await import("@/lib/actions/settings");
const {
  autoPostDue,
  deleteRecurringRule,
  postDueRecurring,
  postRecurringNow,
  saveRecurringRule,
  setRecurringActive,
  setRecurringSkipped,
} = await import("@/lib/actions/recurring");

type RuleRow = {
  id: number;
  name: string;
  amount: number;
  day_of_month: number | null;
  next_run: string;
  active: number;
  managed: string | null;
};
const incomeRules = () =>
  db.prepare("SELECT * FROM recurring_rules WHERE type = 'income' ORDER BY id").all() as unknown as RuleRow[];
const posted = () =>
  db.prepare("SELECT date, amount, recurring_id FROM transactions ORDER BY date, id").all() as unknown as Array<{
    date: string;
    amount: number;
    recurring_id: number | null;
  }>;
const configure = (income: number, day: number | "", day2: number | "" = "") =>
  updateSettings({
    monthly_income: String(income),
    salary_day: String(day),
    salary_day_2: String(day2),
  });

beforeEach(async () => {
  await resetDb();
  setToday("2026-12-20");
  makeAccount();
});

test("A-1: pausar el sueldo no crea otra regla ni registra nada", async () => {
  await configure(500_000_000, 30);
  await autoPostDue();
  const [salary] = incomeRules();
  await setRecurringActive(salary.id, false);

  setToday("2026-12-31");
  await autoPostDue();

  assert.equal(incomeRules().length, 1);
  assert.equal(posted().length, 0);
});

test("A-1: al reactivar no se registran los meses de la pausa", async () => {
  await configure(500_000_000, 30);
  await autoPostDue();
  const [salary] = incomeRules();
  await setRecurringActive(salary.id, false);

  setToday("2027-03-10");
  await setRecurringActive(salary.id, true);
  await autoPostDue();

  assert.equal(posted().length, 0);
  assert.equal(incomeRules()[0].next_run, "2027-03-30");
});

test("reactivar un apartado conserva su fecha: dice si está abierto", async () => {
  const id = makeRule({
    account_id: makeAccount(), reserve: 1, auto_post: 0, active: 0, next_run: "2026-10-10",
  });
  await setRecurringActive(id, true);
  const rule = db.prepare("SELECT next_run FROM recurring_rules WHERE id = ?").get(id) as { next_run: string };
  assert.equal(rule.next_run, "2026-10-10");
});

test("M-3: si el día nuevo ya pasó, el pago pendiente conserva su fecha", async () => {
  await configure(500_000_000, 30);
  await autoPostDue();
  await configure(600_000_000, 15);
  let [salary] = incomeRules();
  assert.equal(salary.next_run, "2026-12-30");
  assert.equal(salary.amount, 600_000_000);

  setToday("2026-12-30");
  await autoPostDue();
  [salary] = incomeRules();
  assert.equal(salary.next_run, "2027-01-15");
  assert.deepEqual(posted().map((row) => [row.date, row.amount]), [["2026-12-30", 600_000_000]]);
});

test("M-3: si el día nuevo no ha pasado, el próximo pago se mueve", async () => {
  await configure(500_000_000, 30);
  await autoPostDue();
  setToday("2026-12-31");
  await autoPostDue();
  assert.equal(incomeRules()[0].next_run, "2027-01-30");

  await configure(500_000_000, 15);
  assert.equal(incomeRules()[0].next_run, "2027-01-15");
});

test("un segundo pago parte el monto en dos reglas, y quitarlo lo devuelve", async () => {
  await configure(500_000_000, 30);
  await configure(500_000_000, 30, 15);
  let rules = incomeRules();
  assert.deepEqual(rules.map((rule) => [rule.managed, rule.amount, rule.next_run]), [
    ["salary", 250_000_000, "2026-12-30"],
    ["salary_2", 250_000_000, "2027-01-15"],
  ]);

  setToday("2027-01-16");
  await autoPostDue();
  await configure(500_000_000, 30);
  rules = incomeRules();
  assert.deepEqual(rules.map((rule) => [rule.managed, rule.amount]), [["salary", 500_000_000]]);
  assert.deepEqual(posted().map((row) => [row.date, row.recurring_id !== null]), [
    ["2026-12-30", true],
    ["2027-01-15", false],
  ]);
});

test("guardar Ajustes sin cambiar el sueldo no toca la regla", async () => {
  await configure(500_000_000, 30);
  const before = incomeRules();
  await updateSettings({ monthly_income: "500000000", salary_day: "30", salary_day_2: "", dti_limit: "35" });
  assert.deepEqual(incomeRules(), before);
});

test("ingreso en cero pausa el sueldo; al volver, se reactiva", async () => {
  await configure(500_000_000, 30);
  await configure(0, 30);
  assert.equal(incomeRules()[0].active, 0);

  setToday("2027-04-02");
  await configure(500_000_000, 30);
  const [salary] = incomeRules();
  assert.equal(salary.active, 1);
  assert.equal(salary.next_run, "2027-04-30");
  await autoPostDue();
  assert.equal(posted().length, 0);
});

test("una pausa del usuario no se reactiva al cambiar el ingreso", async () => {
  await configure(500_000_000, 30);
  await setRecurringActive(incomeRules()[0].id, false);
  await configure(0, 30);
  await configure(600_000_000, 30);
  const [salary] = incomeRules();
  assert.equal(salary.active, 0);
  assert.equal(salary.amount, 600_000_000);
});

test("una regla de sueldo creada a mano se adopta: un solo ingreso por fecha", async () => {
  makeRule({
    account_id: makeAccount(), name: "Sueldo", type: "income", amount: 480_000_000,
    day_of_month: 30, start_date: "2026-12-30",
  });
  await configure(500_000_000, 30);
  setToday("2026-12-31");
  await autoPostDue();
  assert.deepEqual(posted().map((row) => [row.date, row.amount]), [["2026-12-30", 500_000_000]]);
});

test("el monto, el día y el borrado del sueldo solo pasan por Ajustes", async () => {
  await configure(500_000_000, 30);
  const [salary] = incomeRules();
  assert.equal((await deleteRecurringRule(salary.id)).ok, false);

  const account = makeAccount({ name: "Otra" });
  const saved = await saveRecurringRule({
    id: salary.id, name: "Mi sueldo", type: "expense", amount: 1, accountId: account,
    frequency: "weekly", dayOfMonth: null, startDate: "2026-01-01", reserve: true,
  });
  assert.equal(saved.ok, true);
  assert.deepEqual(
    { ...db.prepare(
      "SELECT name, type, amount, account_id, frequency, day_of_month, next_run, reserve FROM recurring_rules WHERE id = ?",
    ).get(salary.id) },
    {
      name: "Mi sueldo", type: "income", amount: 500_000_000, account_id: account,
      frequency: "monthly", day_of_month: 30, next_run: "2026-12-30", reserve: 0,
    },
  );
});

test("sin ingreso configurado no se toca ninguna regla", async () => {
  makeRule({ account_id: makeAccount(), name: "Sueldo", type: "income", start_date: "2027-01-05" });
  setSettings({ monthly_income: "0" });
  const before = incomeRules();
  await autoPostDue();
  assert.deepEqual(incomeRules(), before);
});

test("B-5: si una parte falla, las demás corren y se avisa el error", async () => {
  const rule = makeRule({ account_id: makeAccount(), name: "Arriendo", start_date: "2026-12-05" });
  await configure(500_000_000, 30);
  db.exec("DELETE FROM recurring_rules WHERE managed IS NOT NULL");
  db.exec("CREATE TEMP TRIGGER falla BEFORE INSERT ON recurring_rules BEGIN SELECT RAISE(ABORT, 'falla'); END");
  const log = console.error;
  console.error = () => {};
  try {
    const result = await autoPostDue();
    assert.equal(result.ok, false);
    assert.deepEqual(posted().map((row) => row.recurring_id), [rule], "lo vencido se registró igual");
  } finally {
    console.error = log;
    db.exec("DROP TRIGGER falla");
  }
});

/* ------------------------------ Fase 4 ------------------------------ */

type FullRule = RuleRow & {
  skipped_on: string | null;
  paused_from: string | null;
  paused_until: string | null;
};
const ruleById = (id: number) =>
  db.prepare("SELECT * FROM recurring_rules WHERE id = ?").get(id) as unknown as FullRule;
const dates = () => posted().map((row) => row.date);

test("B-4: no se registra ahora si está pausada, en pausa, terminada o pagada", async () => {
  const account_id = makeAccount();
  const cases: Array<Record<string, string | number>> = [
    { active: 0 },
    { paused_from: "2026-12-01", paused_until: "2027-01-31" },
    { end_date: "2026-12-10" },
    { skipped_on: "2026-12-28" },
  ];
  for (const extra of cases) {
    const id = makeRule({ account_id, next_run: "2026-12-28", auto_post: 0, ...extra });
    const result = await postRecurringNow(id);
    assert.equal(result.ok, false, JSON.stringify(extra));
  }
  assert.equal(posted().length, 0);
});

test("B-4: registrar el último pago antes del fin termina la regla", async () => {
  const id = makeRule({
    account_id: makeAccount(), next_run: "2026-12-28", day_of_month: 28, end_date: "2027-01-15", auto_post: 0,
  });
  assert.equal((await postRecurringNow(id)).ok, true);
  assert.deepEqual(dates(), ["2026-12-28"]);
  assert.equal(ruleById(id).active, 0);
});

test("B-2: en una semanal, “Ya pagué” salta solo esa fecha", async () => {
  const id = makeRule({
    account_id: makeAccount(), frequency: "weekly", start_date: "2026-12-03", next_run: "2026-12-24",
  });
  assert.equal((await setRecurringSkipped(id, true)).ok, true);
  assert.equal(ruleById(id).skipped_on, "2026-12-24");
  assert.equal((await setRecurringSkipped(id, true)).ok, false, "un segundo “Ya pagué” da error");

  setToday("2027-01-07");
  await autoPostDue();
  assert.deepEqual(dates(), ["2026-12-31", "2027-01-07"]);
  assert.equal(ruleById(id).skipped_on, null, "la marca se limpia al pasarla");
});

test("B-2: deshacer “Ya pagué” vuelve a contar esa fecha", async () => {
  const id = makeRule({
    account_id: makeAccount(), frequency: "weekly", start_date: "2026-12-03", next_run: "2026-12-24",
  });
  await setRecurringSkipped(id, true);
  await setRecurringSkipped(id, false);
  setToday("2026-12-31");
  await autoPostDue();
  assert.deepEqual(dates(), ["2026-12-24", "2026-12-31"]);
});

test("B-2: “Ya pagué” no aplica a un pago de otro mes ni a un apartado", async () => {
  const account_id = makeAccount();
  const later = makeRule({ account_id, next_run: "2027-01-05" });
  const reserve = makeRule({ account_id, next_run: "2026-12-05", reserve: 1, auto_post: 0 });
  assert.equal((await setRecurringSkipped(later, true)).ok, false);
  assert.equal((await setRecurringSkipped(reserve, true)).ok, false);
});

test("B-2: sin registro automático, la fecha pagada se pasa y no traba la regla", async () => {
  const id = makeRule({
    account_id: makeAccount(), next_run: "2026-12-20", day_of_month: 20, auto_post: 0,
  });
  await setRecurringSkipped(id, true);
  setToday("2027-01-05");
  await postDueRecurring();
  assert.equal(posted().length, 0);
  assert.equal(ruleById(id).next_run, "2027-01-20");
  assert.equal((await postRecurringNow(id)).ok, true);
  assert.deepEqual(dates(), ["2027-01-20"]);
});

test("pausa por fechas: solo se registra lo de fuera del rango, y el rango se limpia", async () => {
  const id = makeRule({
    account_id: makeAccount(), next_run: "2027-03-30", day_of_month: 30,
    paused_from: "2027-03-01", paused_until: "2027-05-31",
  });
  setToday("2027-06-30");
  await autoPostDue();
  assert.deepEqual(dates(), ["2027-06-30"]);
  const rule = ruleById(id);
  assert.equal(rule.paused_from, null);
  assert.equal(rule.paused_until, null);
  assert.equal(rule.next_run, "2027-07-30");
});

test("pausa por fechas: se valida al guardar", async () => {
  const accountId = makeAccount();
  const base = { name: "Gym", type: "expense" as const, amount: 10_000_000, accountId,
    frequency: "monthly" as const, startDate: "2026-12-20" };
  const backwards = await saveRecurringRule({ ...base, pausedFrom: "2027-03-01", pausedUntil: "2027-02-01" });
  assert.equal(backwards.ok, false);
  const reserve = await saveRecurringRule({ ...base, reserve: true, pausedFrom: "2027-03-01" });
  assert.equal(reserve.ok, false);
  const openFromToday = await saveRecurringRule({ ...base, pausedFrom: "2026-12-20" });
  assert.equal(openFromToday.ok, false);
  const ok = await saveRecurringRule({ ...base, pausedFrom: "2027-03-01", pausedUntil: "2027-05-31" });
  assert.equal(ok.ok, true);
  const saved = ruleById(ok.ok ? ok.data! : 0);
  assert.deepEqual([saved.paused_from, saved.paused_until], ["2027-03-01", "2027-05-31"]);
});

test("reactivar: lo vencido en la pausa no se registra", async () => {
  const id = makeRule({
    account_id: makeAccount(), next_run: "2026-09-30", day_of_month: 30, active: 0,
  });
  await setRecurringActive(id, true);
  await autoPostDue();
  assert.equal(posted().length, 0);
  assert.equal(ruleById(id).next_run, "2026-12-30");
});

test("reactivar conserva una pausa programada y termina la que está corriendo", async () => {
  const account_id = makeAccount();
  const future = makeRule({
    account_id, next_run: "2026-12-30", day_of_month: 30, active: 0,
    paused_from: "2027-02-01", paused_until: "2027-03-31",
  });
  const running = makeRule({
    account_id, next_run: "2026-11-30", day_of_month: 30, paused_from: "2026-11-01",
  });
  await setRecurringActive(future, true);
  await setRecurringActive(running, true);
  assert.deepEqual([ruleById(future).paused_from, ruleById(future).paused_until], ["2027-02-01", "2027-03-31"]);
  assert.deepEqual([ruleById(running).paused_from, ruleById(running).next_run], [null, "2026-12-30"]);
});

test("B-17: con inicio pasado, sin atrasados registra solo desde hoy", async () => {
  const result = await saveRecurringRule({
    name: "Arriendo", type: "expense", amount: 100_000_000, accountId: makeAccount(),
    frequency: "monthly", dayOfMonth: 20, startDate: "2026-09-20",
  });
  assert.equal(result.ok, true);
  await autoPostDue();
  assert.deepEqual(dates(), ["2026-12-20"]);
  assert.equal(ruleById(result.ok ? result.data! : 0).next_run, "2027-01-20");
});

test("B-17: con atrasados registra los anteriores y el de hoy", async () => {
  await saveRecurringRule({
    name: "Arriendo", type: "expense", amount: 100_000_000, accountId: makeAccount(),
    frequency: "monthly", dayOfMonth: 20, startDate: "2026-09-20", backfill: true,
  });
  await autoPostDue();
  assert.deepEqual(dates(), ["2026-09-20", "2026-10-20", "2026-11-20", "2026-12-20"]);
});

test("B-17: el primer pago respeta el día aunque el inicio sea otro", async () => {
  const result = await saveRecurringRule({
    name: "Internet", type: "expense", amount: 10_000_000, accountId: makeAccount(),
    frequency: "monthly", dayOfMonth: 30, startDate: "2026-12-10",
  });
  assert.equal(ruleById(result.ok ? result.data! : 0).next_run, "2026-12-30");
});

test("editar el día no pierde el pago pendiente ni revive meses pasados", async () => {
  const accountId = makeAccount();
  const id = makeRule({
    account_id: accountId, start_date: "2026-11-27", next_run: "2026-12-27", day_of_month: 27,
  });
  const edit = (day: number) =>
    saveRecurringRule({
      id, name: "Gym", type: "expense", amount: 10_000_000, accountId,
      frequency: "monthly", dayOfMonth: day, startDate: `2026-11-${day}`,
    });
  await edit(15);
  assert.equal(ruleById(id).next_run, "2026-12-15");
  await edit(28);
  assert.equal(ruleById(id).next_run, "2026-12-28");
});
