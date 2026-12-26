import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSchedule } from "./amortization";
import { buildCardSchedule, purchaseRateEa } from "./card";
import { debtBalanceByMonth, type ProjectionEvent } from "./projection";
import { applyScenarios, scenarioEvents, type ScenarioContext, type ScenarioDebt } from "./scenarios";

const salary = (date: string, amount: number): ProjectionEvent => ({
  id: `salary-${date}`,
  date,
  kind: "salary",
  label: "Sueldo",
  amount,
  informational: false,
  group: "income",
});
const prima: ProjectionEvent = {
  id: "prima-2027-06-30",
  date: "2027-06-30",
  kind: "prima",
  label: "Prima",
  amount: 150_000_000,
  informational: false,
  group: "income",
};

function ctx(over: Partial<ScenarioContext> = {}): ScenarioContext {
  return {
    today: "2026-12-26",
    from: "2026-12-27",
    to: "2027-12-31",
    baseEvents: [],
    monthlyIncome: 600_000_000,
    debts: [],
    cards: [{ id: 7, name: "Nu", statementDay: 20, paymentDay: 5 }],
    receivables: [],
    ...over,
  };
}

const sum = (events: ProjectionEvent[]) => events.reduce((total, event) => total + event.amount, 0);

test("cambio de sueldo: escala los dos pagos desde el mes y no toca la prima", () => {
  const baseEvents = [
    salary("2027-01-15", 300_000_000),
    salary("2027-01-30", 300_000_000),
    salary("2027-02-15", 300_000_000),
    salary("2027-02-28", 300_000_000),
    prima,
  ];
  const out = scenarioEvents(
    { id: "s", active: true, type: "salary", from: "2027-02", monthly: 720_000_000 },
    ctx({ baseEvents }),
  );
  assert.deepEqual(
    out.events.map((event) => [event.date, event.amount, event.group]),
    [
      ["2027-02-15", 60_000_000, "scenario"],
      ["2027-02-28", 60_000_000, "scenario"],
    ],
  );
});

test("gasto puntual: el mes en curso cae mañana y uno futuro el día 1", () => {
  const now = scenarioEvents(
    { id: "a", active: true, type: "oneoff", month: "2026-12", amount: 5_000, name: "Arreglo", direction: "out" },
    ctx(),
  );
  const later = scenarioEvents(
    { id: "b", active: true, type: "oneoff", month: "2027-03", amount: 9_000, name: "Bono", direction: "in" },
    ctx(),
  );
  assert.deepEqual(now.events.map((event) => [event.date, event.amount, event.label]), [["2026-12-27", -5_000, "Arreglo"]]);
  assert.deepEqual(later.events.map((event) => [event.date, event.amount]), [["2027-03-01", 9_000]]);
});

test("préstamo nuevo: desembolso y cuotas iguales a buildSchedule, y su línea de deuda", () => {
  const out = scenarioEvents(
    { id: "p", active: true, type: "loan", amount: 1_000_000_000, rateEa: 27.9, termMonths: 6, month: "2027-02", paymentDay: 5 },
    ctx(),
  );
  const schedule = buildSchedule({
    principal: 1_000_000_000,
    annualRateEa: 27.9,
    termMonths: 6,
    startDate: "2027-02-01",
    paymentDay: 5,
    firstPaymentDate: "2027-03-05",
  });
  assert.deepEqual(out.events[0], {
    id: "scenario-p-disbursement",
    date: "2027-02-01",
    kind: "income",
    label: "Préstamo nuevo",
    amount: 1_000_000_000,
    informational: false,
    meta: "Desembolso",
    group: "scenario",
  });
  assert.deepEqual(
    out.events.slice(1).map((event) => [event.date, event.amount]),
    schedule.rows.map((row) => [row.date, -row.payment]),
  );
  assert.equal(out.newInstallment, schedule.rows[0].payment);
  const balances = debtBalanceByMonth(out.debtLines, ["2027-01", "2027-02", "2027-03", "2027-08"], "2026-12-26");
  assert.equal(balances.get("2027-01"), 0);
  assert.equal(balances.get("2027-02"), 1_000_000_000);
  assert.equal(balances.get("2027-03"), schedule.rows[0].balance);
  assert.equal(balances.get("2027-08"), 0);
});

test("compra a cuotas con tarjeta: mismas fechas y cuotas que buildCardSchedule, sin entrada de plata", () => {
  const out = scenarioEvents(
    { id: "c", active: true, type: "card_purchase", amount: 300_000_000, cardId: 7, installments: 3, month: "2027-01", rateEa: null },
    ctx(),
  );
  const card = buildCardSchedule({
    amount: 300_000_000,
    purchaseDate: "2027-01-01",
    statementDay: 20,
    paymentDay: 5,
    installments: 3,
    annualRateEa: purchaseRateEa(3),
  });
  assert.deepEqual(
    out.events.map((event) => [event.date, event.amount]),
    card.map((row) => [row.paymentDate, -row.amount]),
  );
  assert.ok(out.events.every((event) => event.amount < 0));
  assert.equal(out.debtLines[0].since, "2027-01-01");

  const gone = scenarioEvents(
    { id: "c", active: true, type: "card_purchase", amount: 1, cardId: 99, installments: 1, month: "2027-01", rateEa: null },
    ctx(),
  );
  assert.equal(gone.events.length, 0);
  assert.match(gone.warning ?? "", /tarjeta/);
});

function debtOf(over: Partial<ScenarioDebt> = {}): ScenarioDebt {
  const scheduleInput = {
    principal: 1_200_000_000,
    annualRateEa: 24,
    termMonths: 12,
    startDate: "2026-11-01",
    paymentDay: 5,
    extraPayment: 0,
  };
  const schedule = buildSchedule(scheduleInput);
  // Pagadas las cuotas de noviembre y diciembre.
  const balance = schedule.rows[1].balance;
  return {
    id: 3,
    name: "Moto",
    fraction: 1,
    currentBalance: balance,
    myBalance: balance,
    monthlyPayment: schedule.monthlyPayment,
    scheduleInput,
    rows: schedule.rows,
    paidFractions: [
      [schedule.rows[0].date, 1],
      [schedule.rows[1].date, 1],
    ],
    ...over,
  };
}

test("abono extra: termina antes, ahorra intereses y los movimientos cuadran con el cronograma nuevo", () => {
  const debt = debtOf();
  const out = scenarioEvents({ id: "x", active: true, type: "extra_payment", debtId: 3, monthly: 50_000_000 }, ctx({ debts: [debt] }));
  const fresh = buildSchedule({
    ...debt.scheduleInput,
    principal: debt.currentBalance,
    monthlyPayment: debt.monthlyPayment,
    extraPayment: 50_000_000,
    startDate: "2026-12-26",
    firstPaymentDate: "2027-01-05",
  });
  const oldRemaining = debt.rows.filter((row) => row.date >= "2027-01-05");
  assert.ok(out.payoff && out.payoff.monthsSooner > 0);
  assert.equal(out.payoff?.monthsSooner, oldRemaining.length - fresh.rows.length);
  assert.equal(
    out.payoff?.interestSaved,
    oldRemaining.reduce((total, row) => total + row.interest, 0) - fresh.totalInterest,
  );
  assert.equal(out.payoff?.payoffDate, fresh.payoffDate);
  // Base + escenario = cuotas del cronograma nuevo.
  assert.equal(
    sum(out.events),
    oldRemaining.reduce((total, row) => total + row.payment, 0) - fresh.rows.reduce((total, row) => total + row.payment, 0),
  );
  assert.equal(out.events[0].amount, -50_000_000);
  assert.deepEqual(out.replaces, ["debt-3"]);
});

test("abono extra: respeta el abono ya guardado y la fracción de una deuda compartida", () => {
  const withSaved = debtOf({ scheduleInput: { ...debtOf().scheduleInput, extraPayment: 20_000_000 } });
  const out = scenarioEvents(
    { id: "x", active: true, type: "extra_payment", debtId: 3, monthly: 30_000_000 },
    ctx({ debts: [{ ...withSaved, fraction: 0.5 }] }),
  );
  const fresh = buildSchedule({
    ...withSaved.scheduleInput,
    principal: withSaved.currentBalance,
    monthlyPayment: withSaved.monthlyPayment,
    extraPayment: 50_000_000,
    startDate: "2026-12-26",
    firstPaymentDate: "2027-01-05",
  });
  assert.equal(out.payoff?.payoffDate, fresh.payoffDate);
  assert.equal(out.events[0].amount, -Math.round(fresh.rows[0].payment * 0.5) + Math.round(withSaved.rows[2].payment * 0.5));
});

test("presto plata: sale ese mes y vuelve en cuotas que suman lo prestado", () => {
  const out = scenarioEvents(
    { id: "l", active: true, type: "lend", amount: 100_000_001, month: "2027-01", repayMonth: "2027-03", installments: 3 },
    ctx(),
  );
  assert.deepEqual(
    out.events.map((event) => [event.date, event.amount]),
    [
      ["2027-01-01", -100_000_001],
      ["2027-03-01", 33_333_333],
      ["2027-04-01", 33_333_333],
      ["2027-05-01", 33_333_335],
    ],
  );
  assert.equal(sum(out.events), 0);
});

test("plata que me deben: todas las que tienen fecha llegan cada una en su fecha", () => {
  const receivables = [
    { id: 1, memberName: "Ana", description: "Libro", amount: 45_000_000, dueDate: "2027-03-31" },
    { id: 2, memberName: "Luis", description: "", amount: 12_000_000, dueDate: "2026-12-20" },
    { id: 3, memberName: "Ana", description: "Cine", amount: 8_000_000, dueDate: null },
  ];
  const all = scenarioEvents(
    { id: "r", active: true, type: "receivable", familyEntryId: null, amount: null, month: null, allDated: true },
    ctx({ receivables }),
  );
  assert.deepEqual(
    all.events.map((event) => [event.date, event.amount, event.label]),
    [
      ["2027-03-31", 45_000_000, "Me paga Ana"],
      ["2026-12-27", 12_000_000, "Me paga Luis"],
    ],
  );
  const one = scenarioEvents(
    { id: "r", active: true, type: "receivable", familyEntryId: 3, amount: null, month: "2027-02", allDated: false },
    ctx({ receivables }),
  );
  assert.deepEqual(one.events.map((event) => [event.date, event.amount]), [["2027-02-01", 8_000_000]]);
});

test("dos escenarios activos suman sus movimientos; uno inactivo no entra", () => {
  const scenarios = [
    { id: "a", active: true, type: "oneoff" as const, month: "2027-02", amount: 1_000, name: "A", direction: "out" as const },
    { id: "b", active: true, type: "oneoff" as const, month: "2027-02", amount: 3_000, name: "B", direction: "in" as const },
    { id: "c", active: false, type: "oneoff" as const, month: "2027-02", amount: 9_000, name: "C", direction: "in" as const },
  ];
  const result = applyScenarios(scenarios, ctx(), []);
  assert.equal(sum(result.events), 2_000);
  assert.equal(result.outcomes.size, 3);
  const reversed = applyScenarios([...scenarios].reverse(), ctx(), []);
  assert.equal(sum(reversed.events), 2_000);
});

test("el abono extra reemplaza la línea de la deuda y la deuda baja más rápido", () => {
  const debt = debtOf();
  const baseLine = {
    id: "debt-3",
    name: "Moto",
    balanceToday: debt.myBalance,
    fraction: 1,
    rows: debt.rows.map((row) => ({ date: row.date, balance: row.balance, principal: row.principal + row.extra })),
  };
  const result = applyScenarios(
    [{ id: "x", active: true, type: "extra_payment", debtId: 3, monthly: 50_000_000 }],
    ctx({ debts: [debt] }),
    [baseLine],
  );
  assert.equal(result.debtLines.length, 1);
  const months = ["2027-01", "2027-03"];
  const before = debtBalanceByMonth([baseLine], months, "2026-12-26");
  const after = debtBalanceByMonth(result.debtLines, months, "2026-12-26");
  assert.equal(before.get("2027-01")! - after.get("2027-01")!, 50_000_000);
  assert.ok(after.get("2027-03")! < before.get("2027-03")!);
});
