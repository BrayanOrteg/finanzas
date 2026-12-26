import assert from "node:assert/strict";
import { test } from "node:test";
import { computeCapacity, creditImpact } from "./capacity";

test("crédito nuevo: % antes y después, contra el límite, y la cuota máxima que cabe", () => {
  const impact = creditImpact({
    netIncome: 500_000_000,
    existingInstallments: 50_000_000,
    dtiLimit: 30,
    newInstallments: 75_000_000,
    annualRateEa: 27.9,
    termMonths: 12,
  });
  assert.equal(impact.dtiBefore, 10);
  assert.equal(impact.dtiAfter, 25);
  assert.equal(impact.fits, true);
  assert.equal(impact.riskBefore.label, "Excelente");
  assert.equal(impact.riskAfter.label, "Saludable");
  // 30 % de 5.000.000 = 1.500.000, menos 500.000 de cuotas.
  assert.equal(impact.maxInstallment, 100_000_000);
  assert.equal(
    impact.maxPrincipal,
    computeCapacity({ netIncome: 500_000_000, existingInstallments: 50_000_000, maxDtiPct: 30, annualRateEa: 27.9, termMonths: 12 })
      .maxPrincipal,
  );

  const over = creditImpact({
    netIncome: 500_000_000,
    existingInstallments: 50_000_000,
    dtiLimit: 30,
    newInstallments: 120_000_000,
    annualRateEa: 27.9,
    termMonths: 12,
  });
  assert.equal(over.dtiAfter, 34);
  assert.equal(over.fits, false);
  assert.equal(over.riskAfter.label, "Moderado");
});

test("sin ingreso no se aprueba nada", () => {
  const impact = creditImpact({
    netIncome: 0,
    existingInstallments: 10,
    dtiLimit: 30,
    newInstallments: 10,
    annualRateEa: 0,
    termMonths: 1,
  });
  assert.equal(impact.dtiAfter, 0);
  assert.equal(impact.fits, false);
});
