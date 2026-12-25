import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSchedule, type AmortizationInput } from "./amortization";
import { scheduleInputFor } from "./card";

const base = { principal: 400_000, annualRateEa: 0, termMonths: 4, startDate: "2027-01-20" };
const dates = (input: Partial<AmortizationInput>) =>
  buildSchedule({ ...base, ...input }).rows.map((row) => row.date);

test("M-1: con pago el 31, un febrero corto no arrastra el 28", () => {
  assert.deepEqual(dates({ paymentDay: 31, firstPaymentDate: "2027-02-28" }), [
    "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31",
  ]);
  assert.deepEqual(dates({ paymentDay: 30, firstPaymentDate: "2027-02-28" }), [
    "2027-02-28", "2027-03-30", "2027-04-30", "2027-05-30",
  ]);
});

test("M-1: sin día de pago, todas caen el día de la primera", () => {
  assert.deepEqual(dates({ firstPaymentDate: "2027-02-05" }), [
    "2027-02-05", "2027-03-05", "2027-04-05", "2027-05-05",
  ]);
});

test("M-1: una primera cuota puesta a mano no cambia el día de las demás", () => {
  assert.deepEqual(dates({ paymentDay: 4, firstPaymentDate: "2027-02-10" }), [
    "2027-02-10", "2027-03-04", "2027-04-04", "2027-05-04",
  ]);
});

test("sin primera cuota, igual que antes", () => {
  assert.deepEqual(dates({ paymentDay: 31 }), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.deepEqual(dates({}), ["2027-02-20", "2027-03-20", "2027-04-20", "2027-05-20"]);
});

test("scheduleInputFor arma el ciclo de la tarjeta y respeta una primera cuota puesta", () => {
  const debt = {
    principal: 400_000, annual_rate_ea: 0, term_months: 4, monthly_payment: null, extra_payment: 0,
    start_date: "2027-01-20", payment_day: null, first_payment_date: null,
  };
  const card = { statementDay: 14, paymentDay: 31 };
  assert.deepEqual(scheduleInputFor(debt, card), {
    principal: 400_000, annualRateEa: 0, termMonths: 4, monthlyPayment: null, extraPayment: 0,
    startDate: "2027-01-20", paymentDay: 31, firstPaymentDate: "2027-02-28",
  });
  assert.equal(
    scheduleInputFor({ ...debt, first_payment_date: "2027-03-10" }, card).firstPaymentDate,
    "2027-03-10",
  );
  assert.equal(scheduleInputFor({ ...debt, payment_day: 12 }, null).paymentDay, 12);
});
