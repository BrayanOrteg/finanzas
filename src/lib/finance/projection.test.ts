import assert from "node:assert/strict";
import { test } from "node:test";
import type { CalendarEvent } from "./calendar";
import {
  NO_ADJUSTMENTS,
  buildCashflowProjection,
  categoryMonthly,
  debtBalanceByMonth,
  monthsOfRange,
  spread,
  toProjectionEvents,
  variableEvents,
  variableRemainingThisMonth,
  type ProjectionEvent,
  type VariableSpending,
} from "./projection";

const ev = (date: string, amount: number, group: ProjectionEvent["group"] = "fixed"): ProjectionEvent => ({
  id: `${group}-${date}-${amount}`,
  date,
  kind: amount > 0 ? "income" : "expense",
  label: `${group} ${date}`,
  amount,
  informational: false,
  group,
});

const run = (events: ProjectionEvent[], from = "2027-01-01", to = "2027-03-31", liquid = 1_000) =>
  buildCashflowProjection({ liquid, from, to, events, debtBalanceByMonth: new Map() });

test("spread reparte exacto y deja el residuo en el último día", () => {
  assert.deepEqual(spread(10, 3), [3, 3, 4]);
  assert.deepEqual(spread(9, 3), [3, 3, 3]);
  assert.deepEqual(spread(5, 0), []);
});

test("el calendario se agrupa y los recordatorios en 0 se descartan", () => {
  const base = { id: "x", label: "x", informational: false } as const;
  const events: CalendarEvent[] = [
    { ...base, date: "2027-01-05", kind: "salary", amount: 100 },
    { ...base, date: "2027-01-05", kind: "prima", amount: 50 },
    { ...base, date: "2027-01-06", kind: "expense", amount: -10 },
    { ...base, date: "2027-01-07", kind: "debt", amount: -20 },
    { ...base, date: "2027-01-08", kind: "card", amount: 0, informational: true },
    { ...base, date: "2027-01-08", kind: "wishlist", amount: 0, informational: true },
    { ...base, date: "2027-01-08", kind: "family", amount: 0, informational: true },
    { ...base, date: "2027-01-08", kind: "transfer", amount: -30, informational: true },
  ];
  assert.deepEqual(
    toProjectionEvents(events).map((event) => event.group),
    ["income", "income", "fixed", "debt"],
  );
});

test("el mínimo del mes capta un día negativo aunque el mes cierre en positivo", () => {
  const result = run([ev("2027-01-10", -1_500), ev("2027-01-20", 2_000, "income")]);
  const [jan] = result.months;
  assert.equal(jan.closing, 1_500);
  assert.equal(jan.minBalance, -500);
  assert.equal(jan.minBalanceDate, "2027-01-10");
  assert.equal(result.firstNegative, "2027-01-10");
  assert.deepEqual(result.tightest, { date: "2027-01-10", balance: -500 });
});

test("un mes sin eventos abre y cierra con el saldo anterior", () => {
  const result = run([ev("2027-01-10", -100), ev("2027-03-10", -100)]);
  assert.deepEqual(
    result.months.map((month) => [month.month, month.opening, month.closing]),
    [
      ["2027-01", 1_000, 900],
      ["2027-02", 900, 900],
      ["2027-03", 900, 800],
    ],
  );
  assert.equal(result.firstNegative, null);
  assert.equal(result.finalBalance, 800);
});

test("cada grupo suma en su columna y el variable no se lista como evento", () => {
  const result = run(
    [ev("2027-01-02", 500, "income"), ev("2027-01-03", -30, "variable"), ev("2027-01-04", -70, "plan")],
    "2027-01-01",
    "2027-01-31",
  );
  const [jan] = result.months;
  assert.equal(jan.byGroup.income, 500);
  assert.equal(jan.byGroup.variable, -30);
  assert.equal(jan.byGroup.plan, -70);
  assert.deepEqual(jan.events.map((event) => event.group), ["income", "plan"]);
});

const spending = (over: Partial<VariableSpending> = {}): VariableSpending => ({
  windowDays: 30,
  windowStart: "2026-12-01",
  categories: [
    { id: 1, name: "Mercado", color: "#000", dailyRate: 10, spentThisMonth: 0 },
    { id: 2, name: "Ocio", color: "#000", dailyRate: 5, spentThisMonth: 0 },
  ],
  installments: { windowTotal: 0, thisMonth: 0 },
  ...over,
});

test("el ajuste por categoría reemplaza al global en esa categoría", () => {
  const adjustments = { globalPct: 10, byCategory: [{ categoryId: 2, monthly: 999 }] };
  assert.equal(categoryMonthly(spending().categories[0], adjustments, 30), 330);
  assert.equal(categoryMonthly(spending().categories[1], adjustments, 30), 999);
  assert.equal(categoryMonthly(spending().categories[0], NO_ADJUSTMENTS, 31), 310);
});

test("el variable del mes en curso es lo que falta por categoría, sin bajar de 0", () => {
  const data = spending({
    categories: [
      { id: 1, name: "Mercado", color: "#000", dailyRate: 10, spentThisMonth: 100 },
      // Gastar de más en Ocio no baja lo que falta de Mercado.
      { id: 2, name: "Ocio", color: "#000", dailyRate: 5, spentThisMonth: 500 },
    ],
  });
  // Enero tiene 31 días: Mercado 310 − 100 = 210; Ocio 155 − 500 → 0.
  assert.equal(variableRemainingThisMonth(data, NO_ADJUSTMENTS, "2027-01"), 210);
});

test("el variable reparte lo que falta en los días que quedan y el mes entero después", () => {
  const data = spending({
    categories: [{ id: 1, name: "Mercado", color: "#000", dailyRate: 10, spentThisMonth: 100 }],
  });
  const events = variableEvents({
    spending: data,
    adjustments: NO_ADJUSTMENTS,
    from: "2027-01-22",
    to: "2027-02-28",
    today: "2027-01-21",
  });
  const sum = (month: string) =>
    events.filter((event) => event.date.startsWith(month)).reduce((total, event) => total + event.amount, 0);
  // Enero: 310 − 100 = 210 en los 10 días del 22 al 31.
  assert.equal(sum("2027-01"), -210);
  assert.equal(events.filter((event) => event.date.startsWith("2027-01")).length, 10);
  // Febrero completo: 10 × 28.
  assert.equal(sum("2027-02"), -280);
  assert.ok(events.every((event) => event.group === "variable" && event.amount < 0));
});

test("un horizonte que corta un mes solo emite los días que entran", () => {
  const events = variableEvents({
    spending: spending({ categories: [{ id: 1, name: "M", color: "#000", dailyRate: 10, spentThisMonth: 0 }] }),
    adjustments: NO_ADJUSTMENTS,
    from: "2027-02-01",
    to: "2027-02-10",
    today: "2027-01-31",
  });
  assert.equal(events.length, 10);
  assert.equal(events.reduce((total, event) => total + event.amount, 0), -100);
});

test("la deuda al cierre de mes sigue el cronograma con tu fracción", () => {
  const rows = [
    { date: "2027-01-05", balance: 600, principal: 400 },
    { date: "2027-02-05", balance: 200, principal: 400 },
    { date: "2027-03-05", balance: 0, principal: 200 },
  ];
  const months = monthsOfRange("2026-12-27", "2027-03-31");
  const balances = debtBalanceByMonth(
    [{ id: "d", name: "D", balanceToday: 500, fraction: 0.5, rows }],
    months,
    "2026-12-26",
  );
  // Hoy debes 500 (tu mitad de 1.000). Cada mes baja la mitad de lo amortizado.
  assert.deepEqual([...balances.values()], [500, 300, 100, 0]);
});

test("un adelanto de hoy se mantiene en la línea de deuda", () => {
  const rows = [
    { date: "2027-01-05", balance: 600, principal: 400 },
    { date: "2027-02-05", balance: 200, principal: 400 },
    { date: "2027-03-05", balance: 0, principal: 200 },
  ];
  // El cronograma dice 1.000 hoy, pero ya solo debes 700: termina antes.
  const balances = debtBalanceByMonth(
    [{ id: "d", name: "D", balanceToday: 700, fraction: 1, rows }],
    ["2027-01", "2027-02", "2027-03"],
    "2026-12-26",
  );
  assert.deepEqual([...balances.values()], [300, 0, 0]);
});

test("el saldo de tarjeta sin cuotas cuenta hasta su fecha de pago", () => {
  const balances = debtBalanceByMonth(
    [{ id: "card-1", name: "Tarjeta", balanceToday: 900, fraction: 1, rows: [], until: "2027-01-05" }],
    ["2026-12", "2027-01", "2027-02"],
    "2026-12-26",
  );
  assert.deepEqual([...balances.values()], [900, 0, 0]);
});

test("el camino al mínimo suma el variable hasta ese día y cuadra con el saldo", () => {
  const result = run(
    [
      ev("2027-01-05", -600),
      ev("2027-01-06", -50, "variable"),
      ev("2027-01-20", -50, "variable"),
      ev("2027-01-25", -300, "debt"),
      ev("2027-01-28", 2_000, "income"),
      ev("2027-01-29", -50, "variable"),
    ],
    "2027-01-01",
    "2027-01-31",
  );
  const [jan] = result.months;
  assert.equal(jan.minBalanceDate, "2027-01-25");
  assert.equal(jan.variableUntilMin, -100);
  const untilMin = jan.events
    .filter((event) => event.date <= jan.minBalanceDate)
    .reduce((total, event) => total + event.amount, 0);
  assert.equal(jan.opening + untilMin + jan.variableUntilMin, jan.minBalance);
});
