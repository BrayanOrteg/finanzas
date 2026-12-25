import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { makeCard, makeDebt, makeMember } from "@/test/factories";

const { db } = await import("@/lib/db");
const { migratePaymentDates, PAYMENT_DATES_KEY } = await import("@/lib/migrations/payment-dates");

const error = console.error;
console.error = () => {};
after(() => { console.error = error; });

let card: number;
beforeEach(async () => {
  await resetDb();
  card = makeCard({ statement_day: 14, payment_day: 31 });
  db.prepare("DELETE FROM settings WHERE key = ?").run(PAYMENT_DATES_KEY);
});

/** Deuda de 4 cuotas: la primera el 28-feb, y antes todas quedaban el 28. */
function debtWithOldDates(row: Record<string, string | number> = {}) {
  const debt = makeDebt({
    account_id: card, principal: 400_000, annual_rate_ea: 0, term_months: 4, start_date: "2027-01-20", ...row,
  });
  db.prepare("INSERT INTO debt_paid_marks (debt_id, due_date, paid_amount) VALUES (?, '2027-03-28', 100000)").run(debt);
  const share = Number(
    db.prepare("INSERT INTO debt_shares (debt_id, member_id, share_pct) VALUES (?, ?, 50)").run(debt, makeMember()).lastInsertRowid,
  );
  db.prepare("INSERT INTO debt_share_payments (share_id, date, amount, due_date) VALUES (?, '2027-03-20', 50000, '2027-03-28')").run(share);
  return debt;
}
const marks = (debt: number) =>
  db.prepare("SELECT due_date FROM debt_paid_marks WHERE debt_id = ?").all(debt).map((row) => row.due_date);
const sharePayments = (debt: number) =>
  db
    .prepare("SELECT p.due_date FROM debt_share_payments p JOIN debt_shares s ON s.id = p.share_id WHERE s.debt_id = ?")
    .all(debt)
    .map((row) => row.due_date);

test("M-1: la marca y el abono de la cuota pasan a la fecha nueva", () => {
  const debt = debtWithOldDates();
  const inactive = debtWithOldDates({ active: 0 });

  assert.deepEqual(migratePaymentDates(db), { moved: 4, failed: [] });
  for (const id of [debt, inactive]) {
    assert.deepEqual(marks(id), ["2027-03-31"]);
    assert.deepEqual(sharePayments(id), ["2027-03-31"]);
  }
  const done = db.prepare("SELECT value FROM settings WHERE key = ?").get(PAYMENT_DATES_KEY);
  assert.equal(done?.value, "done");
});

test("solo corre una vez", () => {
  debtWithOldDates();
  migratePaymentDates(db);
  db.prepare("UPDATE debt_paid_marks SET due_date = '2027-03-28'").run();
  assert.equal(migratePaymentDates(db), null);
  assert.equal(db.prepare("SELECT due_date FROM debt_paid_marks").get()?.due_date, "2027-03-28");
});

test("una deuda que falla no impide migrar las demás", () => {
  const broken = makeDebt({ start_date: "sin fecha", payment_day: 5 });
  const debt = debtWithOldDates();
  const result = migratePaymentDates(db);
  assert.deepEqual(result?.failed, [broken]);
  assert.deepEqual(marks(debt), ["2027-03-31"]);
});

test("las deudas cuyas fechas no cambian quedan igual", () => {
  const debt = debtWithOldDates({ account_id: makeCard({ payment_day: 4 }) });
  assert.deepEqual(migratePaymentDates(db), { moved: 0, failed: [] });
  assert.deepEqual(marks(debt), ["2027-03-28"]);
});
