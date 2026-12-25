/**
 * La renta desde los ajustes: una sola fórmula para el dashboard y /impuestos.
 *
 * Antes cada pantalla armaba su ingreso bruto y comparaba con topes distintos,
 * así que podían decir cosas diferentes con los mismos datos.
 */
import { primaYearAmount, type PrimaReceipts } from "@/lib/finance/benefits";
import {
  computeSalary,
  declarationStatus,
  estimateIncomeTax,
  TAX_RULES_2026,
  type DeclarationStatus,
  type SalaryBreakdown,
  type TaxEstimate,
} from "@/lib/finance/tax";

/** Valores que /impuestos deja editar antes de guardar (todos en centavos o UVT). */
export type TaxOverrides = Partial<{
  uvt: number;
  smmlv: number;
  otherAssets: number;
  deductions: number;
  extraAnnual: number;
  incomeUvt: number;
  assetsUvt: number;
  consumptionUvt: number;
}>;

export type TaxInputs = {
  /** Bruto mensual usado: el de Ajustes o, sin él, un respaldo. */
  grossMonthly: number;
  /** true si no hay sueldo bruto en Ajustes y se usó el respaldo. */
  isProxy: boolean;
  auxiliaries: number;
  salary: SalaryBreakdown;
  primaAnnual: number;
  extraAnnual: number;
  grossAnnual: number;
  contributionsAnnual: number;
  assets: number;
  uvt: number;
  smmlv: number;
  thresholds: { income: number; assets: number; consumption: number };
  status: DeclarationStatus;
  estimate: TaxEstimate;
};

/** Un número de los ajustes, o el de respaldo si está vacío, es 0 o no es número. */
function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Una cifra que se puede editar: el valor editado manda aunque sea 0. */
function pick(override: number | undefined, value: string | undefined): number {
  if (override !== undefined && Number.isFinite(override)) return Math.max(0, override);
  return Math.max(0, Number(value) || 0);
}

export function taxInputsFromSettings(
  settings: Readonly<Record<string, string | undefined>>,
  context: {
    /** Ingreso promedio de los últimos meses: respaldo si no hay sueldo bruto. */
    averageIncome: number;
    accountAssets: number;
    annualExpenses: number;
    year: number;
    primaReceipts?: PrimaReceipts;
    overrides?: TaxOverrides;
  },
): TaxInputs {
  const overrides = context.overrides ?? {};
  // Campo vacío o inválido => valor oficial, no 1 centavo.
  const uvt = overrides.uvt || num(settings.tax_uvt, TAX_RULES_2026.uvt);
  const smmlv = overrides.smmlv || num(settings.tax_smmlv, TAX_RULES_2026.smmlv);

  const grossSetting = Number(settings.salary_gross || 0);
  const isProxy = grossSetting <= 0;
  const grossMonthly = isProxy
    ? context.averageIncome || Number(settings.monthly_income || 0)
    : grossSetting;
  const auxiliaries = Number(settings.salary_auxiliaries || 0);
  const salary = computeSalary({
    gross: grossMonthly,
    auxiliaries,
    healthPct: Number(settings.salary_health_pct || 4),
    pensionPct: Number(settings.salary_pension_pct || 4),
    solidarityPct:
      !settings.salary_solidarity_pct || settings.salary_solidarity_pct === "auto"
        ? "auto"
        : Number(settings.salary_solidarity_pct),
    other: 0,
    smmlv,
  });

  // La prima es un pago laboral del año en que se recibe: entra al ingreso bruto
  // (y se exime dentro del 25 % global del art. 206 num. 10). Las cesantías no
  // entran: son renta exenta (art. 206 num. 4) a este nivel de ingreso.
  const primaAnnual = primaYearAmount(
    context.year,
    { grossMonthly, startDate: settings.job_start_date || null },
    undefined,
    context.primaReceipts ?? {},
  );
  const extraAnnual = pick(overrides.extraAnnual, settings.salary_extra_annual);
  const grossAnnual = (grossMonthly + auxiliaries) * 12 + primaAnnual + extraAnnual;
  const contributionsAnnual = (salary.health + salary.pension + salary.solidarity) * 12;
  const assets = context.accountAssets + pick(overrides.otherAssets, settings.tax_other_assets);

  const thresholds = {
    income: overrides.incomeUvt || num(settings.tax_income_uvt, TAX_RULES_2026.incomeThresholdUvt),
    assets: overrides.assetsUvt || num(settings.tax_assets_uvt, TAX_RULES_2026.assetsThresholdUvt),
    consumption:
      overrides.consumptionUvt ||
      num(settings.tax_consumption_uvt, TAX_RULES_2026.consumptionThresholdUvt),
  };
  const status = declarationStatus({
    grossAnnual,
    assets,
    consumption: context.annualExpenses,
    uvt,
    incomeThresholdUvt: thresholds.income,
    assetsThresholdUvt: thresholds.assets,
    consumptionThresholdUvt: thresholds.consumption,
  });
  const estimate = estimateIncomeTax({
    grossAnnual,
    contributionsAnnual,
    deductionsAnnual: pick(overrides.deductions, settings.tax_deductions),
    uvt,
  });

  return {
    grossMonthly,
    isProxy,
    auxiliaries,
    salary,
    primaAnnual,
    extraAnnual,
    grossAnnual,
    contributionsAnnual,
    assets,
    uvt,
    smmlv,
    thresholds,
    status,
    estimate,
  };
}
