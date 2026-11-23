import assert from "node:assert/strict";
import { test } from "node:test";

import { buildCardSchedule, purchaseRateEa } from "./card";
import { buildSchedule } from "./amortization";
import { evaluateWishlistItem, evaluateWishlistPlan, type WishlistContext } from "./wishlist";

function context(overrides: Partial<WishlistContext> = {}): WishlistContext {
  return {
    today: "2026-11-15",
    liquid: 4_000_000_00,
    monthlyIncome: 5_520_000_00,
    monthlyExpenses: 500_000_00,
    debtPayments: 700_000_00,
    totalDebt: 3_000_000_00,
    maxDebtRate: 27.9,
    emergencyMonths: 3,
    pendingUntilSalary: 600_000_00,
    nextSalaryDate: "2026-11-27",
    freeThisMonth: 4_320_000_00,
    cashflow: [
      { id: "s", date: "2026-11-27", amount: 5_520_000_00, label: "Salario" },
      { id: "c", date: "2026-12-04", amount: -700_000_00, label: "Cuotas" },
      { id: "s2", date: "2026-12-27", amount: 5_520_000_00, label: "Salario" },
      { id: "c2", date: "2027-01-04", amount: -700_000_00, label: "Cuotas" },
    ],
    ...overrides,
  };
}

const card = { statementDay: 14, paymentDay: 4, creditLimit: 13_800_000_00, balance: -9_440_000_00 };

test("el veredicto no contradice al saldo proyectado", () => {
  // freeThisMonth negativo (ingreso − gastos − cuotas) era el veneno: la fórmula
  // antigua lo multiplicaba por los meses hasta la cuota y decía "No recomendado"
  // aunque el sueldo del 27-nov cubriera de sobra el pago del 4-ene.
  const evaluation = evaluateWishlistItem(context({ freeThisMonth: -1_500_000_00 }), {
    amount: 1_100_000_00,
    targetDate: null,
    method: "credit_card",
    installments: 1,
    card,
  });
  assert.ok(evaluation.projection, "debe proyectar a la fecha de pago");
  // Con el sueldo de noviembre y diciembre, la cuota del 4-ene deja $12.540.000.
  assert.ok(
    evaluation.projection.balance > 0,
    `saldo proyectado debía ser positivo, fue ${evaluation.projection.balance}`,
  );
  assert.notEqual(
    evaluation.verdict,
    "risky",
    "no puede decir 'No recomendado' con un saldo proyectado positivo",
  );
});

test("una cuota que sí quiebra el flujo se marca como riesgo con el mismo número", () => {
  const evaluation = evaluateWishlistItem(
    context({ cashflow: [{ id: "c", date: "2026-12-04", amount: -700_000_00, label: "Cuotas" }] }),
    { amount: 3_900_000_00, targetDate: null, method: "credit_card", installments: 1, card },
  );
  assert.equal(evaluation.verdict, "risky");
  const reason = evaluation.reasons.find((item) => item.tone === "negative");
  assert.ok(reason, "debe explicar por qué es riesgoso");
  // La explicación usa el saldo proyectado real, no un promedio mensual.
  assert.match(reason!.text, /saldo proyectado/);
  assert.ok(evaluation.projection && evaluation.projection.balance < 0);
});

test("el mínimo del plan es un punto del mismo recorrido que la proyección", () => {
  const items = [
    { id: 1, name: "A", amount: 1_000_000_00, targetDate: null, method: "credit_card" as const, installments: 1, card },
    { id: 2, name: "B", amount: 200_000_00, targetDate: "2026-11-20", method: "cash" as const, installments: 1, card: null },
  ];
  const plan = evaluateWishlistPlan(context(), items);
  assert.equal(plan.minBalanceDate, "2026-11-20");
  // líquido 4.000.000 − 200.000 de la compra en efectivo
  assert.equal(plan.minBalance, 3_800_000_00);
  assert.equal(plan.projection?.balance, plan.minBalance, "proyección y riesgo son el mismo motor");
});

test("compra en efectivo antes del sueldo usa el saldo de hoy", () => {
  const evaluation = evaluateWishlistItem(context(), {
    amount: 4_500_000_00,
    targetDate: "2026-11-20",
    method: "cash",
    installments: 1,
    card: null,
  });
  assert.equal(evaluation.canPayNow, false, "hoy no alcanza");
  assert.equal(evaluation.verdict, "risky", "y tampoco alcanza para esa fecha");
});

test("una sola cuota no genera intereses", () => {
  assert.equal(purchaseRateEa(1), 0);
  const rows = buildCardSchedule({
    amount: 1_000_000_00,
    purchaseDate: "2026-11-15",
    statementDay: 14,
    paymentDay: 4,
    installments: 1,
    annualRateEa: purchaseRateEa(1),
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 1_000_000_00, "la cuota es el monto, sin recargo");
  // Compraste el 15, después del corte del 14: paga el 4 de enero.
  assert.equal(rows[0].paymentDate, "2027-01-04");
});

test("el plan simula la misma cuota que la deuda que se crea", () => {
  const installments = 3;
  const amount = 900_000_00;
  const simulated = buildCardSchedule({
    amount,
    purchaseDate: "2026-11-15",
    statementDay: 14,
    paymentDay: 4,
    installments,
    annualRateEa: purchaseRateEa(installments),
  });
  // La deuda que crea el formulario al comprar: 27,9 % EA, 3 meses, primera cuota
  // la del ciclo de la tarjeta.
  const real = buildSchedule({
    principal: amount,
    annualRateEa: purchaseRateEa(installments),
    termMonths: installments,
    startDate: "2026-11-15",
    paymentDay: 4,
    firstPaymentDate: "2027-01-04",
  });
  assert.equal(simulated.length, real.rows.length, "mismo número de cuotas");
  for (let index = 0; index < simulated.length; index += 1) {
    assert.equal(simulated[index].paymentDate, real.rows[index].date, `fecha ${index + 1}`);
    assert.equal(simulated[index].amount, real.rows[index].payment, `cuota ${index + 1}`);
  }
  assert.ok(
    simulated[0].amount > Math.round(amount / installments),
    "con tasa la cuota simulada ya no es el mero reparto del monto",
  );
});
