import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cesantiasState,
  primaEventsInRange,
  primaKey,
  primaSemesterAmount,
  primaYearAmount,
} from "./benefits";

// Salario ordinario de $6.000.000, en centavos.
const gross = 600_000_000;

test("año completo: la prima es exactamente un mes de salario al año", () => {
  const input = { grossMonthly: gross, startDate: "2024-01-01" };
  assert.equal(primaSemesterAmount(2026, 1, input), gross / 2, "primer semestre = medio mes");
  assert.equal(primaSemesterAmount(2026, 2, input), gross / 2, "segundo semestre = medio mes");
  assert.equal(primaYearAmount(2026, input), gross, "el año suma UN mes, no más");
});

test("los dos pagos caen en junio y diciembre, en el día de pago de la nómina", () => {
  const input = { grossMonthly: gross, startDate: "2024-01-01" };
  const events = primaEventsInRange(input, "2026-01-01", "2026-12-31", 27);
  assert.deepEqual(
    events.map((event) => [event.date, event.amount]),
    [
      ["2026-06-27", gross / 2],
      ["2026-12-27", gross / 2],
    ],
  );
});

test("empezar a trabajar a mitad de año: el semestre se prorratea", () => {
  const input = { grossMonthly: gross, startDate: "2026-03-15" };
  // 15-mar a 30-jun = 108 días trabajados de los 180 del semestre, y la prima
  // es un mes por AÑO: 108/360 del salario.
  const h1 = primaSemesterAmount(2026, 1, input);
  assert.equal(h1, Math.round((gross * 108) / 360));
  assert.ok(h1 < gross / 2, "menos que medio mes, porque no trabajó el semestre entero");
  assert.equal(primaSemesterAmount(2026, 2, input), gross / 2, "el segundo semestre sí está completo");

  // Entraste el 28-jun: el pago de junio (27) ya había pasado, así que esos 3
  // días trabajados NO se pierden, se pagan junto con el semestre siguiente.
  const late = { grossMonthly: gross, startDate: "2026-06-28" };
  const events = primaEventsInRange(late, "2026-01-01", "2026-12-31", 27);
  assert.deepEqual(
    events.map((event) => [event.date, event.half, event.amount]),
    [
      ["2026-12-27", 1, Math.round((gross * 3) / 360)],
      ["2026-12-27", 2, gross / 2],
    ],
    "los dos semestres se cobran el 27-dic, cada uno con su monto",
  );

  // Y si entras después del pago de diciembre, el semestre rueda al junio del año
  // siguiente: no se emite nada en el año de ingreso.
  const decemberEntry = { grossMonthly: gross, startDate: "2026-12-28" };
  assert.deepEqual(
    primaEventsInRange(decemberEntry, "2026-01-01", "2026-12-31", 27).map((e) => e.date),
    [],
  );
  assert.deepEqual(
    primaEventsInRange(decemberEntry, "2027-01-01", "2027-12-31", 27).map(
      (e) => `${e.date} ${e.half} ${e.amount}`,
    ),
    [
      `2027-06-27 2 ${Math.round((gross * 4) / 360)}`,
      `2027-06-27 1 ${gross / 2}`,
      `2027-12-27 2 ${gross / 2}`,
    ],
    "los 4 días trabajados de 2026 (28 a 31-dic) se pagan el 27-jun-2027, junto con el primer semestre de 2027",
  );
});

test("un semestre empezado antes del 1 de enero del año no existe", () => {
  const input = { grossMonthly: gross, startDate: "2026-07-01" };
  assert.equal(primaSemesterAmount(2026, 1, input), 0);
  assert.equal(primaYearAmount(2026, input), gross / 2);
});

test("el prorrateo nunca pasa de medio mes aunque el semestre tenga 181 días", () => {
  const input = { grossMonthly: gross, startDate: "2020-01-01" };
  assert.equal(primaSemesterAmount(2024, 1, input), gross / 2, "2024 fue bisiesto: 181 días");
  assert.equal(primaSemesterAmount(2026, 2, input), gross / 2, "jul-dic tiene 184 días reales");
});

test("cesantías: un mes por año, y el acumulado del año crece hasta hoy", () => {
  const input = { grossMonthly: gross, startDate: "2024-01-01" };
  const state = cesantiasState(input, "2026-11-20")!;
  // 1-ene a 20-nov de 2026 = 324 días de los 360 del año comercial.
  assert.equal(state.accruedThisYear, Math.round((gross * 324) / 360));
  assert.equal(state.lastYearTotal, gross, "2025 completo = un mes");
  assert.equal(state.totalAccrued, gross * 2 + Math.round((gross * 324) / 360), "2024 + 2025 + 2026");
  assert.deepEqual(state.years.map((y) => y.year), [2024, 2025, 2026]);
  assert.equal(state.nextConsignDate, "2027-02-28", "se consigna hasta el 28-feb del año siguiente");
});

test("cesantías de un año incompleto: solo lo trabajado", () => {
  const input = { grossMonthly: gross, startDate: "2026-03-15" };
  const state = cesantiasState(input, "2026-11-20")!;
  const days = 251; // 15-mar a 20-nov inclusivo
  assert.equal(state.accruedThisYear, Math.round((gross * days) / 360));
  assert.equal(state.lastYearTotal, 0, "no hay año anterior");
  assert.equal(state.totalAccrued, state.accruedThisYear);
});

test("sin fecha de ingreso no se inventan prestaciones", () => {
  const input = { grossMonthly: gross, startDate: null };
  assert.deepEqual(primaEventsInRange(input, "2026-01-01", "2027-12-31", 27), []);
  assert.equal(cesantiasState(input, "2026-11-20"), null);
  // El monto anual alimenta la estimación de renta: sin fecha debe ser 0, no un año.
  assert.equal(primaYearAmount(2026, input), 0);
  assert.equal(primaSemesterAmount(2026, 1, input), 0);
  assert.equal(primaSemesterAmount(2026, 2, input), 0);
});

test("el día de pago 31 se ajusta a meses cortos", () => {
  const input = { grossMonthly: gross, startDate: "2024-01-01" };
  const events = primaEventsInRange(input, "2026-01-01", "2026-12-31", 31);
  assert.equal(events[0].date, "2026-06-30", "junio tiene 30 días");
  assert.equal(events[1].date, "2026-12-31");
});

test("la prima ya recibida no se espera otra vez y cuenta por lo que llegó", () => {
  const input = { grossMonthly: 600_000_000, startDate: "2026-10-01" };
  const received = { [primaKey(2026, 2)]: 150_000_000 };
  assert.equal(primaEventsInRange(input, "2026-12-01", "2026-12-31", 27)[0]?.amount, 153_333_333);
  assert.deepEqual(primaEventsInRange(input, "2026-12-01", "2026-12-31", 27, received), []);
  assert.equal(primaYearAmount(2026, input, undefined, received), 150_000_000);
  assert.equal(primaEventsInRange(input, "2027-06-01", "2027-06-30", 27, received).length, 1, "el semestre que sigue sí");
});
