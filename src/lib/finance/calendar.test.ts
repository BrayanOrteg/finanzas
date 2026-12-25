import assert from "node:assert/strict";
import { test } from "node:test";
import { isPausedOn, recurringOccurrences, ruleStatus, type RecurringLike } from "./calendar";

const rule = (extra: Partial<RecurringLike> = {}): RecurringLike => ({
  id: 1,
  name: "Gym",
  type: "expense",
  amount: 10_000_000,
  frequency: "monthly",
  interval_count: 1,
  day_of_month: 30,
  start_date: "2026-01-30",
  end_date: null,
  next_run: "2027-01-30",
  active: 1,
  ...extra,
});

test("una pausa de marzo a mayo no genera eventos en esos meses; junio sí", () => {
  const paused = rule({ paused_from: "2027-03-01", paused_until: "2027-05-31" });
  assert.deepEqual(recurringOccurrences(paused, "2027-01-01", "2027-06-30"), [
    "2027-01-30",
    "2027-02-28",
    "2027-06-30",
  ]);
});

test("la fecha marcada con “Ya pagué” no aparece; las demás sí", () => {
  const weekly = rule({
    frequency: "weekly", day_of_month: null, next_run: "2026-12-17", skipped_on: "2026-12-24",
  });
  assert.deepEqual(recurringOccurrences(weekly, "2026-12-01", "2026-12-31"), [
    "2026-12-17",
    "2026-12-31",
  ]);
});

test("una pausa sin fin sigue abierta; inactiva es pausa siempre", () => {
  const open = rule({ paused_from: "2027-03-01" });
  assert.equal(isPausedOn(open, "2027-02-28"), false);
  assert.equal(isPausedOn(open, "2030-01-01"), true);
  assert.equal(isPausedOn(rule({ active: 0 }), "2027-01-01"), true);
});

test("ruleStatus devuelve los cuatro estados", () => {
  const today = "2027-04-15";
  assert.equal(ruleStatus(rule(), today), "active");
  assert.equal(ruleStatus(rule({ active: 0 }), today), "paused");
  assert.equal(ruleStatus(rule({ paused_from: "2027-03-01", paused_until: "2027-05-31" }), today), "paused_range");
  assert.equal(ruleStatus(rule({ paused_from: "2027-06-01" }), today), "active", "pausa programada");
  assert.equal(ruleStatus(rule({ end_date: "2026-12-31" }), today), "ended");
});
