import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProjection, debtsForProjection } from "./projection";

const base = {
  startMonth: "2026-12", months: 5, liquidBalance: 0, monthlyExpenses: 0, familyNet: 0,
  incomeGrowthPct: 0, expenseGrowthPct: 0, extraDebtPayment: 0, debts: [],
};

test("M-2: la deuda compartida se proyecta solo con tu parte", () => {
  const { debts, staticDebt } = debtsForProjection(
    [{
      id: 1, name: "Nevera", myBalance: 600_000, payment: 200_000, annual_rate_ea: 20,
      schedule: { rows: [{ payment: 200_000 }] }, shares: [{ share_pct: 50, share_amount: null }],
    }],
    [{ mine: 100 }, { mine: 50 }],
  );
  assert.deepEqual(debts, [{ id: 1, name: "Nevera", balance: 600_000, rateEa: 20, payment: 100_000 }]);
  assert.equal(staticDebt, 150);
});

test("cada mes usa su ingreso programado", () => {
  const income = (monthlyIncomeByMonth: number[]) =>
    buildProjection({ ...base, monthlyIncomeByMonth }).map((row) => row.income);
  assert.deepEqual(income([5, 0, 0, 5, 7]), [5, 0, 0, 5, 7]);
  assert.deepEqual(income([5]), [5, 5, 5, 5, 5], "un solo valor es un ingreso fijo");
  assert.deepEqual(income([]), [0, 0, 0, 0, 0]);
});
