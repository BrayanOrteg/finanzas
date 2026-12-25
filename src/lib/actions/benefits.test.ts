import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setToday } from "@/test/clock";
import { makeAccount, makeRule, setSettings } from "@/test/factories";
import { mockNextCache } from "@/test/next-cache";

mockNextCache();
const { db, lastId } = await import("@/lib/db");
const { getBenefits, getCalendarData, getPlanningContext } = await import("@/lib/queries");
const { linkPrimaReceipt, unlinkPrimaReceipt } = await import("@/lib/actions/benefits");

let account: number;
let prima: number;
const december = { year: 2026, half: 2 as const };

beforeEach(async () => {
  await resetDb();
  setToday("2026-12-20");
  account = makeAccount();
  // Como en la base real: entró el 1-oct, cobra el 27 y la prima llegó el 15.
  setSettings({
    monthly_income: "500000000", salary_day: "27", salary_gross: "600000000", job_start_date: "2026-10-01",
  });
  makeRule({
    account_id: account, name: "Salario", type: "income", amount: 500_000_000, day_of_month: 27,
    start_date: "2026-12-27", managed: "salary",
  });
  prima = income("2026-12-15", 150_000_000, "Prima de diciembre");
});

function income(date: string, amount: number, description: string, type = "income") {
  return lastId(
    db.prepare("INSERT INTO transactions (date, type, amount, account_id, description) VALUES (?, ?, ?, ?, ?)")
      .run(date, type, amount, account, description),
  );
}
const primaEvents = () => getCalendarData("2026-12").events.filter((event) => event.kind === "prima");

test("la prima vinculada sale del calendario y cuenta por lo que llegó", async () => {
  assert.equal(primaEvents()[0]?.amount, 153_333_333);
  const before = getPlanningContext();
  const [candidate] = getBenefits().primaCandidates;
  assert.equal(candidate.id, prima, "la que dice prima va primero");

  assert.deepEqual(await linkPrimaReceipt({ ...december, transactionId: prima }), { ok: true });
  assert.deepEqual(primaEvents(), []);
  assert.equal(getPlanningContext().cashflow.length, before.cashflow.length - 1);
  const benefits = getBenefits();
  assert.equal(benefits.primaYear, 150_000_000);
  assert.equal(benefits.upcoming[0]?.date, "2027-06-27");
  assert.deepEqual(benefits.prima[0].received?.amount, 150_000_000);
  assert.ok(!benefits.primaCandidates.some((row) => row.id === prima));
});

test("desvincular o borrar el movimiento la vuelve a esperar", async () => {
  await linkPrimaReceipt({ ...december, transactionId: prima });
  await unlinkPrimaReceipt(december);
  assert.equal(primaEvents().length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get()?.n, 1, "el movimiento queda");

  await linkPrimaReceipt({ ...december, transactionId: prima });
  db.prepare("DELETE FROM transactions WHERE id = ?").run(prima);
  assert.equal(primaEvents().length, 1);
});

test("solo un ingreso, y un movimiento no es la prima de dos semestres", async () => {
  const expense = income("2026-12-16", 1_000, "Almuerzo", "expense");
  assert.equal((await linkPrimaReceipt({ ...december, transactionId: expense })).ok, false);
  await linkPrimaReceipt({ ...december, transactionId: prima });
  assert.equal((await linkPrimaReceipt({ year: 2027, half: 1, transactionId: prima })).ok, false);
});
