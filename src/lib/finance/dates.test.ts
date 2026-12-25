import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceRecurring, firstOccurrenceFrom } from "./dates";

const monthly = (day: number | null) => ({ frequency: "monthly" as const, interval_count: 1, day_of_month: day });

test("el día 31 se recorta en febrero y vuelve en marzo", () => {
  assert.equal(advanceRecurring("2027-01-31", monthly(31)), "2027-02-28");
  assert.equal(advanceRecurring("2027-02-28", monthly(31)), "2027-03-31");
});

test("la primera ocurrencia incluye hoy y no pierde la fase quincenal", () => {
  const biweekly = { frequency: "biweekly" as const, interval_count: 1, day_of_month: null };
  assert.equal(firstOccurrenceFrom("2026-12-01", "2026-12-15", biweekly), "2026-12-15");
  assert.equal(firstOccurrenceFrom("2026-12-01", "2026-12-16", biweekly), "2026-12-29");
  assert.equal(firstOccurrenceFrom("2027-01-30", "2026-12-20", monthly(30)), "2027-01-30");
});

test("B-14: un año de dos dígitos usa una ventana de siglo", async () => {
  const { parseFlexibleDate } = await import("./dates");
  assert.equal(parseFlexibleDate("31/12/99"), "1999-12-31");
  assert.equal(parseFlexibleDate("01/02/26"), "2026-02-01");
  assert.equal(parseFlexibleDate("2026-02-30"), null);
});

test("B-17: el primer pago de una mensual cae en su día; inicio pasado cuenta los de antes", async () => {
  const { countOccurrences, firstAnchor } = await import("./dates");
  assert.equal(firstAnchor("2026-12-10", monthly(30)), "2026-12-30");
  assert.equal(firstAnchor("2026-12-31", monthly(30)), "2027-01-30");
  assert.equal(firstAnchor("2026-12-10", monthly(null)), "2026-12-10");
  const anchor = firstAnchor("2026-09-20", monthly(20));
  assert.equal(countOccurrences(anchor, "2026-12-20", monthly(20)), 3, "hoy no cuenta");
  assert.equal(countOccurrences("2026-12-21", "2026-12-20", monthly(20)), 0);
});
