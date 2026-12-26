import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setToday } from "@/test/clock";
import {
  makeAccount,
  makeCard,
  makeDebt,
  makeFamilyEntry,
  makeMember,
  makeRule,
  setSettings,
} from "@/test/factories";

const { db } = await import("@/lib/db");
const { getCalendarData, getProjectionData, getVariableSpending } = await import("@/lib/queries");
const { buildCalendarTimeline, flowRange } = await import("@/lib/finance/calendar");

const INCOME = 500_000_000;
let account: number;

beforeEach(async () => {
  await resetDb();
  setToday("2026-12-20");
  account = makeAccount({ initial_balance: 300_000_000 });
});

const expense = (row: Record<string, string | number | null>) => {
  const columns = Object.keys(row);
  db.prepare(
    `INSERT INTO transactions (type, ${columns.join(", ")}) VALUES ('expense', ${columns.map(() => "?").join(", ")})`,
  ).run(...Object.values(row));
  return Number(db.prepare("SELECT last_insert_rowid() AS id").get()!.id);
};

const category = (name: string) => {
  db.prepare("INSERT OR IGNORE INTO categories (name, kind) VALUES (?, 'expense')").run(name);
  return Number((db.prepare("SELECT id FROM categories WHERE name = ?").get(name) as { id: number }).id);
};

test("criterio de éxito: sin variable, familia, plan ni tarjeta, el saldo diario es el del calendario", () => {
  setSettings({ monthly_income: String(INCOME), salary_day: "30" });
  makeRule({
    account_id: account, name: "Salario", type: "income", amount: INCOME, day_of_month: 30,
    start_date: "2026-12-30", managed: "salary",
  });
  makeRule({ account_id: account, name: "Arriendo", amount: 150_000_000, day_of_month: 5, start_date: "2027-01-05" });
  // Empieza este mes: sin cuotas vencidas, que el calendario no cuenta y la proyección sí.
  makeDebt({ name: "Crédito", start_date: "2026-12-15", payment_day: 10 });

  const data = getProjectionData();
  const flow = flowRange(data.today);
  const mine = buildCalendarTimeline({
    from: flow.from,
    to: flow.to,
    startBalance: data.liquid,
    events: data.events.filter((event) => event.date <= flow.to),
    nextSalaryDate: null,
  });
  const calendar = getCalendarData("2026-12").timeline;
  const moving = (days: Array<{ date: string; net: number; balance: number }>) =>
    days.filter((day) => day.net !== 0).map((day) => [day.date, day.balance]);
  assert.ok(moving(calendar.days).length >= 4, "el caso tiene sueldo, arriendo y cuotas");
  assert.deepEqual(moving(mine.days), moving(calendar.days));
});

test("el variable no incluye recurrentes, lotes, partes de otros ni compras del plan", () => {
  const mercado = category("Prueba mercado");
  const rule = makeRule({ account_id: account, name: "Netflix", amount: 5_000_000, start_date: "2026-12-01" });
  const batch = Number(
    (db.prepare("INSERT INTO debt_payment_batches (due_date, amount, from_account_id) VALUES ('2026-12-05', 100, ?) RETURNING id").get(account) as { id: number }).id,
  );
  expense({ date: "2026-12-01", amount: 30_000_000, account_id: account, category_id: mercado });
  expense({ date: "2026-12-02", amount: 9_000_000, account_id: account, category_id: mercado, recurring_id: rule });
  expense({ date: "2026-12-03", amount: 9_000_000, account_id: account, category_id: mercado, payment_batch_id: batch });
  expense({ date: "2026-12-04", amount: 9_000_000, account_id: account, category_id: mercado, origin: "share" });
  const bought = expense({ date: "2026-12-05", amount: 9_000_000, account_id: account, category_id: mercado });
  db.prepare(
    "INSERT INTO wishlist_items (name, amount, status, payment_method, purchased_transaction_id) VALUES ('Silla', 9000000, 'purchased', 'cash', ?)",
  ).run(bought);

  const variable = getVariableSpending();
  assert.equal(variable.windowStart, "2026-12-01");
  assert.equal(variable.windowDays, 20);
  assert.equal(variable.categories.length, 1);
  assert.equal(variable.categories[0].spentThisMonth, 30_000_000);
  assert.equal(variable.categories[0].dailyRate, 30_000_000 / 20);
});

test("una compra a cuotas con tarjeta se descuenta del variable una sola vez", () => {
  const card = makeCard({ name: "NU" });
  const ropa = category("Prueba ropa");
  const mercado = category("Prueba mercado");
  // Compra a cuotas registrada como gasto y como deuda dentro del saldo de la tarjeta.
  expense({ date: "2026-12-08", amount: 60_000_000, account_id: card, category_id: ropa });
  makeDebt({ name: "Ropa", account_id: card, account_balance_mode: "account", principal: 60_000_000, start_date: "2026-12-08", term_months: 3 });
  // Compra del plan: su gasto ya se excluye por el enlace; su deuda no se resta otra vez.
  const planTx = expense({ date: "2026-12-09", amount: 40_000_000, account_id: card, category_id: mercado });
  const planDebt = makeDebt({ name: "Plan", account_id: card, account_balance_mode: "account", principal: 40_000_000, start_date: "2026-12-09", term_months: 2 });
  db.prepare(
    "INSERT INTO wishlist_items (name, amount, status, payment_method, purchased_transaction_id, purchased_debt_id) VALUES ('Plan', 40000000, 'purchased', 'credit_card', ?, ?)",
  ).run(planTx, planDebt);
  // Consumo normal con tarjeta: sí cuenta.
  expense({ date: "2026-12-10", amount: 20_000_000, account_id: card, category_id: mercado });

  const variable = getVariableSpending();
  const byName = Object.fromEntries(variable.categories.map((item) => [item.name, item.spentThisMonth]));
  // 80M de la tarjeta este mes (sin el plan) menos 60M de la deuda Ropa = 20M,
  // repartidos en proporción: Ropa 60/80 y Mercado 20/80 de lo que queda.
  assert.equal(variable.installments.thisMonth, 60_000_000);
  assert.equal(byName["Prueba ropa"] + byName["Prueba mercado"], 20_000_000);
  assert.equal(byName["Prueba ropa"], 15_000_000);
  assert.equal(byName["Prueba mercado"], 5_000_000);
});

test("familia: lo que debes entra con monto y una sola vez; lo que te deben no entra en la base", () => {
  const member = makeMember({ name: "Papá" });
  makeFamilyEntry({ member_id: member, direction: "i_owe_them", amount: 50_000_000, due_date: "2027-02-10" });
  makeFamilyEntry({ member_id: member, direction: "i_owe_them", amount: 20_000_000, paid_amount: 5_000_000, status: "partial" });
  makeFamilyEntry({ member_id: member, direction: "they_owe_me", amount: 70_000_000, due_date: "2027-01-15" });

  const data = getProjectionData();
  const family = data.events.filter((event) => event.label.includes("Papá"));
  assert.deepEqual(
    family.map((event) => [event.date, event.amount, event.group]),
    [
      // Sin fecha: mañana, por lo que falta (20M − 5M).
      ["2026-12-21", -15_000_000, "family"],
      ["2027-02-10", -50_000_000, "family"],
    ],
  );
  assert.equal(data.events.some((event) => event.amount === 70_000_000), false);
  assert.deepEqual(
    data.receivables.map((item) => [item.memberName, item.amount, item.dueDate]),
    [["Papá", 70_000_000, "2027-01-15"]],
  );
});

test("un apartado mensual cuenta en cada periodo, no solo en el vigente", () => {
  makeRule({ account_id: account, name: "Vacaciones", amount: 10_000_000, day_of_month: 15, start_date: "2027-01-15", reserve: 1 });
  const data = getProjectionData();
  const dates = data.events.filter((event) => event.label.includes("Vacaciones")).map((event) => event.date);
  assert.deepEqual(dates.slice(0, 3), ["2027-01-15", "2027-02-15", "2027-03-15"]);
  assert.equal(new Set(dates).size, dates.length);
  assert.equal(dates.length, 23, "de enero de 2027 a noviembre de 2028");
});

test("lo vencido y sin pagar de este mes sale mañana", () => {
  makeRule({ account_id: account, name: "Internet", amount: 8_000_000, day_of_month: 10, start_date: "2026-12-10" });
  const data = getProjectionData();
  const internet = data.events.filter((event) => event.label.includes("Internet"));
  assert.deepEqual(internet[0], {
    ...internet[0],
    date: "2026-12-21",
    label: "Pendiente: Internet",
    amount: -8_000_000,
  });
  assert.equal(internet[1].date, "2027-01-10");
});

test("el saldo de tarjeta sin cuotas se paga una vez en su próxima fecha de pago", () => {
  makeCard({ name: "Visa", initial_balance: -50_000_000, payment_day: 4 });
  const data = getProjectionData();
  const card = data.events.filter((event) => event.group === "card");
  assert.deepEqual(card.map((event) => [event.date, event.amount]), [["2027-01-04", -50_000_000]]);
  assert.deepEqual(
    data.debtLines.map((line) => [line.name, line.balanceToday, line.until]),
    [["Visa", 50_000_000, "2027-01-04"]],
  );
});

test("abono extra sobre datos reales: cuotas de la base + escenario = cronograma nuevo", async () => {
  const { applyScenarios } = await import("@/lib/finance/scenarios");
  const { buildSchedule } = await import("@/lib/finance/amortization");
  const id = makeDebt({ name: "Moto", principal: 600_000_000, annual_rate_ea: 24, term_months: 12, start_date: "2026-12-15", payment_day: 10 });
  const data = getProjectionData();
  const debt = data.scenarioInputs.debts.find((item) => item.id === id)!;
  const { events, debtLines } = applyScenarios(
    [{ id: "x", active: true, type: "extra_payment", debtId: id, monthly: 50_000_000 }],
    {
      today: data.today,
      from: data.from,
      to: data.to,
      baseEvents: data.events,
      monthlyIncome: data.scenarioInputs.monthlyIncome,
      debts: data.scenarioInputs.debts,
      cards: data.scenarioInputs.cards,
      receivables: data.receivables,
    },
    data.debtLines,
  );
  const fresh = buildSchedule({
    ...debt.scheduleInput,
    principal: debt.currentBalance,
    monthlyPayment: debt.monthlyPayment,
    extraPayment: 50_000_000,
    startDate: data.today,
    firstPaymentDate: debt.rows[0].date,
  });
  const byDate = new Map<string, number>();
  for (const event of [...data.events.filter((item) => item.group === "debt"), ...events]) {
    byDate.set(event.date, (byDate.get(event.date) ?? 0) + event.amount);
  }
  const expected = new Map(fresh.rows.map((row) => [row.date, -row.payment]));
  assert.deepEqual(
    [...byDate.entries()].filter(([, amount]) => amount !== 0),
    [...expected.entries()],
  );
  assert.equal(debtLines.filter((line) => line.id === `debt-${id}`).length, 1);
  assert.equal(debtLines.find((line) => line.id === `debt-${id}`)!.rows.length, fresh.rows.length);
});

test("% de endeudamiento: ingreso de Ajustes y solo cuotas de deudas con saldo y de 2+ cuotas", async () => {
  const { dtiInputs, getDebtSummary } = await import("@/lib/queries");
  setSettings({ monthly_income: "560000000", dti_limit: "35" });
  makeDebt({ name: "Moto", principal: 600_000_000, term_months: 12, start_date: "2026-12-15", payment_day: 10 });
  makeDebt({ name: "Compra 1 cuota", principal: 90_000_000, term_months: 1, start_date: "2026-12-15", payment_day: 10 });
  makeDebt({ name: "Pagada", principal: 12_000_000, term_months: 2, start_date: "2026-01-01", payment_day: 5 });
  const debt = getDebtSummary();
  const moto = debt.overview.items.find((item) => item.name === "Moto")!;
  const inputs = dtiInputs({ monthly_income: "560000000", dti_limit: "35" }, debt.overview.items);
  assert.equal(inputs.netIncome, 560_000_000);
  assert.equal(inputs.dtiLimit, 35);
  assert.equal(inputs.existingInstallments, moto.payment + moto.extra_payment);
  assert.deepEqual(getProjectionData().capacity, inputs);
  // Sin ingreso en Ajustes, el promedio de ingresos.
  assert.equal(dtiInputs({}, []).netIncome, 0);
});
