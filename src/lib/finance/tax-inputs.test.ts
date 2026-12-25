import assert from "node:assert/strict";
import { test } from "node:test";
import { taxInputsFromSettings } from "./tax-inputs";
import { TAX_RULES_2026 } from "./tax";

const base = { averageIncome: 0, accountAssets: 0, annualExpenses: 0, year: 2026 };

test("B-8: el patrimonio sobre el tope obliga a declarar aunque el ingreso sea bajo", () => {
  const { status } = taxInputsFromSettings(
    { salary_gross: "200000000" },
    { ...base, accountAssets: 4_600 * TAX_RULES_2026.uvt },
  );
  assert.equal(status.checks[0].exceeded, false, "los ingresos no superan el tope");
  assert.equal(status.mustDeclare, true);
  assert.deepEqual(status.exceeded.map((check) => check.kind), ["assets"]);
});

test("B-8: sin sueldo bruto, el respaldo es el promedio; sin promedio, el neto de Ajustes", () => {
  const withAverage = taxInputsFromSettings({ monthly_income: "300000000" }, { ...base, averageIncome: 400_000_000 });
  assert.equal(withAverage.isProxy, true);
  assert.equal(withAverage.grossMonthly, 400_000_000);
  const withoutAverage = taxInputsFromSettings({ monthly_income: "300000000" }, base);
  assert.equal(withoutAverage.grossMonthly, 300_000_000);
});

test("lo que se edita en /impuestos manda sobre lo guardado, aunque sea cero", () => {
  const settings = { salary_gross: "500000000", salary_extra_annual: "100000000", tax_deductions: "50000000" };
  const saved = taxInputsFromSettings(settings, base);
  const edited = taxInputsFromSettings(settings, { ...base, overrides: { extraAnnual: 0 } });
  assert.equal(saved.grossAnnual - edited.grossAnnual, 100_000_000);
  assert.equal(saved.thresholds.income, TAX_RULES_2026.incomeThresholdUvt);
});
