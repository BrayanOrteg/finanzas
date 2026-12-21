import assert from "node:assert/strict";
import { test } from "node:test";

import { buildSchedule } from "./amortization";
import { openInstallments, pendingForDueDate, splitDebtBalance, type SharePaymentLike } from "./shares";

const schedule = buildSchedule({
  principal: 900_000,
  annualRateEa: 0,
  termMonths: 3,
  startDate: "2026-09-13",
  firstPaymentDate: "2026-10-04",
});
const half = { share_pct: 50, share_amount: null };
const whole = { share_pct: 100, share_amount: null };
function pay(amount: number, extra: Partial<SharePaymentLike> = {}): SharePaymentLike {
  return { amount, method: "direct", due_date: null, card_transaction_id: null, batch_id: null, ...extra };
}
function split(
  share: typeof half,
  payments: SharePaymentLike[],
  paid: Array<[string, number]> = [],
  asOf = "2026-12-08",
) {
  return splitDebtBalance({
    schedule, principal: 900_000, asOf, paidAmounts: new Map(paid),
    shares: [{ ...share, payments }],
  });
}

test("que venza la cuota no paga la parte de otra persona", () => {
  assert.deepEqual(split(whole, []), { own: 0, others: 900_000 });
  assert.deepEqual(split(half, []), { own: 0, others: 450_000 }, "la tuya sí sigue el cronograma");
});

test("un pago directo baja la deuda una sola vez, aunque su cuota ya venciera", () => {
  assert.equal(split(whole, [pay(300_000, { due_date: "2026-10-04" })]).others, 600_000);
});

test("plata que llegó a tu cuenta no baja la tarjeta hasta que la pagas", () => {
  for (const method of ["account", "offset"] as const) {
    assert.equal(split(whole, [pay(300_000, { method })]).others, 900_000);
    assert.equal(split(whole, [pay(300_000, { method, card_transaction_id: 7 })]).others, 600_000);
  }
});

test("pagar tu mitad no toca la ajena; adelantarla baja el banco", () => {
  const before = "2026-09-20";
  assert.deepEqual(split(half, [], [["2026-10-04", 150_000]], before), { own: 300_000, others: 450_000 });
  assert.deepEqual(split(half, [], [["2026-10-04", 300_000]], before), { own: 300_000, others: 300_000 });
});

test("quien solo paga capital sigue debiendo los intereses ya cobrados", () => {
  const withInterest = buildSchedule({
    principal: 1_200_000, annualRateEa: 24, termMonths: 12,
    startDate: "2026-03-13", firstPaymentDate: "2026-04-04",
  });
  const payments = withInterest.rows.map((row) => pay(100_000, { due_date: row.date }));
  const result = splitDebtBalance({
    schedule: withInterest, principal: 1_200_000, asOf: "2027-04-01", paidAmounts: new Map(),
    shares: [{ ...whole, payments }],
  });
  assert.equal(result.others, withInterest.totalInterest);
  assert.deepEqual(openInstallments(whole, withInterest, payments), []);
});

test("cuotas abiertas: la ligada se cierra, el abono libre cubre la más vieja", () => {
  assert.deepEqual(openInstallments(whole, schedule, [pay(290_000, { due_date: "2026-10-04" })]), [
    { date: "2026-11-04", amount: 300_000 },
    { date: "2026-12-04", amount: 300_000 },
  ]);
  assert.deepEqual(openInstallments(whole, schedule, [pay(400_000)]), [
    { date: "2026-11-04", amount: 200_000 },
    { date: "2026-12-04", amount: 300_000 },
  ]);
  assert.deepEqual(openInstallments(whole, schedule, [pay(900_000)]), []);
});

test("quien paga la cuota completa debe justo el saldo del cronograma", () => {
  const loan = buildSchedule({
    principal: 1_200_000, annualRateEa: 24, termMonths: 12,
    startDate: "2026-03-13", firstPaymentDate: "2026-04-04",
  });
  const payments = loan.rows.slice(0, 5).map((row) => pay(row.payment, { due_date: row.date }));
  const result = splitDebtBalance({
    schedule: loan, principal: 1_200_000, asOf: "2026-08-10", paidAmounts: new Map(),
    shares: [{ ...whole, payments }],
  });
  assert.equal(result.others, loan.rows[4].balance);
});

const dueDate = "2026-10-04";
function pending(
  shares: Array<{ share_pct: number; card_id: number | null; payments: SharePaymentLike[] }>,
  paid: Array<[string, number]> = [],
) {
  return pendingForDueDate(
    {
      schedule,
      paidFractions: new Map(paid),
      shares: shares.map((share) => ({ ...share, share_amount: null })),
    },
    dueDate,
  );
}

test("M-6: lo que otra persona ya pagó a la tarjeta no se vuelve a pagar", () => {
  const share = (payments: SharePaymentLike[], card_id: number | null = 1) => [{ share_pct: 50, card_id, payments }];
  const tied = { due_date: dueDate };
  assert.deepEqual(pending(share([])), { mine: 150_000, all: 300_000 });
  assert.deepEqual(pending(share([pay(150_000, tied)])), { mine: 150_000, all: 150_000 });
  assert.deepEqual(pending(share([pay(150_000)])), { mine: 150_000, all: 300_000 }, "un abono libre no es de esta cuota");
  assert.deepEqual(
    pending(share([pay(150_000, { ...tied, method: "offset" })])),
    { mine: 150_000, all: 300_000 },
    "un cruce no llega a la tarjeta",
  );
  assert.deepEqual(
    pending(share([pay(150_000, { ...tied, method: "offset" })], null)),
    { mine: 150_000, all: 150_000 },
    "sin tarjeta, todo abono baja la deuda",
  );
});

test("M-6: tus pagos descuentan, y lo ajeno nunca sale de tu plata", () => {
  assert.deepEqual(pending([{ share_pct: 50, card_id: 1, payments: [] }], [[dueDate, 0.5]]), { mine: 0, all: 150_000 });
  assert.deepEqual(pending([{ share_pct: 100, card_id: 1, payments: [] }]), { mine: 0, all: 0 });
  assert.deepEqual(
    pending([{ share_pct: 50, card_id: 1, payments: [pay(200_000, { due_date: dueDate })] }]),
    { mine: 150_000, all: 150_000 },
    "lo que pague de más no reduce tu parte",
  );
});
