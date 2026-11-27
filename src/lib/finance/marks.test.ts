import assert from "node:assert/strict";
import { test } from "node:test";

import { buildSchedule, currentBalanceFromSchedule } from "./amortization";
import { debtPaymentsInRange, type DebtLike } from "./calendar";

// Deuda de $900.000 en 3 cuotas sin interés, primera el 4-ene.
function schedule() {
  return buildSchedule({
    principal: 900_000_000,
    annualRateEa: 0,
    termMonths: 3,
    startDate: "2026-12-20",
    firstPaymentDate: "2027-01-04",
  });
}

test("una cuota marcada como pagada baja el saldo aunque venza en el futuro", () => {
  const sched = schedule();
  const sinPagar = currentBalanceFromSchedule(sched, "2026-12-25", 900_000_000);
  assert.equal(sinPagar, 900_000_000, "a 25-dic nada ha vencido");
  const pagada = currentBalanceFromSchedule(
    sched,
    "2026-12-25",
    900_000_000,
    new Set(["2027-01-04"]),
  );
  assert.equal(pagada, 600_000_000, "pagar la cuota de enero por adelantado deja dos");
});

test("el recorrido se detiene en la primera cuota no pagada (la amortización es secuencial)", () => {
  const sched = schedule();
  // Marcar SOLO la última cuota sin pagar la primera: no se puede consumir la
  // fila 3 saltando la 1.
  const pagada = currentBalanceFromSchedule(
    sched,
    "2026-12-25",
    900_000_000,
    new Set(["2027-03-04"]),
  );
  assert.equal(pagada, 900_000_000, "la marca aislada no consume nada");
});

test("las cuotas marcadas desaparecen de la proyección de obligaciones", () => {
  const sched = schedule();
  const debt: DebtLike = {
    id: 1,
    name: "Prueba",
    payment_day: 4,
    start_date: "2026-12-20",
    payment: 300_000_000,
    currentBalance: 900_000_000,
    payoffDate: "2027-03-04",
    annual_rate_ea: 0,
    schedule: sched,
    paidDates: ["2027-01-04"],
  };
  const events = debtPaymentsInRange(debt, "2026-12-25", "2027-12-31");
  assert.deepEqual(
    events.map((event) => event.date),
    ["2027-02-04", "2027-03-04"],
    "enero ya está pagado: solo febrero y marzo se proyectan",
  );
});

test("sin marcas, la proyección trae las tres cuotas", () => {
  const sched = schedule();
  const debt: DebtLike = {
    id: 1,
    name: "Prueba",
    payment_day: 4,
    start_date: "2026-12-20",
    payment: 300_000_000,
    currentBalance: 900_000_000,
    payoffDate: "2027-03-04",
    annual_rate_ea: 0,
    schedule: sched,
  };
  assert.equal(debtPaymentsInRange(debt, "2026-12-25", "2027-12-31").length, 3);
});
