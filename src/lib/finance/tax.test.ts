import assert from "node:assert/strict";
import { test } from "node:test";

import { computeSalary, TAX_RULES_2026 } from "./tax";

// Sueldo bruto $6.000.000 con auxilios de $300.000.
const input = {
  gross: 600_000_000,
  auxiliaries: 30_000_000,
  smmlv: TAX_RULES_2026.smmlv,
};

test("los auxilios no cotizan salud ni pensión (Ley 100 art. 15)", () => {
  const salary = computeSalary(input);
  // 4 % + 4 % sobre el bruto, NO sobre bruto + auxilios.
  assert.equal(salary.health, 24_000_000, "$240.000");
  assert.equal(salary.pension, 24_000_000, "$240.000");
  assert.equal(salary.contributionBase, 600_000_000, "la base de cotización ignora auxilios");
});

test("los auxilios llegan enteros al neto", () => {
  const salary = computeSalary(input);
  assert.equal(
    salary.net,
    600_000_000 - salary.health - salary.pension - salary.solidarity + 30_000_000,
    "neto = bruto − descuentos + auxilios",
  );
});

test("sin auxilios el cálculo no cambia", () => {
  const sin = computeSalary({ gross: 600_000_000, smmlv: TAX_RULES_2026.smmlv });
  assert.equal(sin.auxiliaries, 0);
  assert.equal(sin.net, 600_000_000 - sin.health - sin.pension - sin.solidarity);
});
