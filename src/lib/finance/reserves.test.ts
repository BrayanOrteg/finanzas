import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCalendarEvents } from "@/lib/finance/calendar";
import { nextReserveDate, reserveDateInRange, reserveIsOpen } from "@/lib/finance/reserves";

const transporte = {
  id: 1,
  name: "Transporte",
  type: "expense" as const,
  amount: 3_500_000,
  frequency: "monthly" as const,
  interval_count: 1,
  day_of_month: null,
  start_date: "2026-11-10",
  end_date: null,
  next_run: "2026-11-10",
  reserve: 1,
};

function eventsOf(rule: typeof transporte, from: string, to: string, today: string) {
  return buildCalendarEvents({
    from, to, today, salaryDay: null, salaryDay2: null, monthlyIncome: 0, virtualSalary: false, recurring: [rule], debts: [],
  });
}

test("sin usar, no se aparta de nuevo aunque pasen los meses", () => {
  const events = eventsOf(transporte, "2027-02-16", "2027-11-30", "2027-02-15");
  assert.equal(events.length, 1);
  assert.equal(events[0].amount, -3_500_000);
  assert.equal(events[0].date, "2027-02-16");
  assert.equal(events[0].reserved, true);
});

test("el apartado abierto no se repite en los meses siguientes del calendario", () => {
  assert.equal(eventsOf(transporte, "2026-12-01", "2026-12-31", "2026-12-19")[0].date, "2026-12-19");
  assert.equal(eventsOf(transporte, "2027-01-01", "2027-01-31", "2026-12-19").length, 0);
  assert.equal(eventsOf(transporte, "2026-11-01", "2026-11-30", "2026-12-19").length, 0);
});

test("al usarlo, el próximo se aparta en la siguiente fecha futura", () => {
  assert.equal(nextReserveDate(transporte, "2026-12-19"), "2027-01-10");
  assert.equal(nextReserveDate(transporte, "2026-12-08"), "2026-12-10");
  assert.equal(nextReserveDate(transporte, "2026-12-10"), "2027-01-10");
  // Usarlo antes de la fecha consume ese apartado.
  assert.equal(nextReserveDate({ ...transporte, next_run: "2027-01-10" }, "2026-12-30"), "2027-02-10");
});

test("el día fijo se conserva al pasar por un mes corto", () => {
  const rule = { ...transporte, day_of_month: 31, next_run: "2027-01-31" };
  assert.equal(nextReserveDate(rule, "2027-02-01"), "2027-02-28");
  assert.equal(nextReserveDate(rule, "2027-03-01"), "2027-03-31");
});

test("un apartado futuro pesa una vez, en su fecha, y respeta el fin", () => {
  const rule = { ...transporte, next_run: "2027-01-10" };
  assert.equal(reserveIsOpen(rule, "2026-12-19"), false);
  assert.equal(reserveDateInRange(rule, "2026-12-20", "2027-09-01", "2026-12-19"), "2027-01-10");
  assert.equal(reserveDateInRange(rule, "2026-12-20", "2026-12-27", "2026-12-19"), null);
  assert.equal(
    reserveDateInRange({ ...rule, end_date: "2026-12-31" }, "2026-12-20", "2027-09-01", "2026-12-19"),
    null,
  );
});
