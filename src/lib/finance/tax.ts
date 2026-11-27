/**
 * Sueldo, aportes y renta para personas naturales en Colombia.
 *
 * Todos los montos están en centavos. Las tasas son porcentajes.
 *
 * Referencias (año gravable 2026, declaración en 2027):
 * - UVT 2026: $52.374 (Resolución DIAN 000238 del 15 de diciembre de 2025).
 * - SMMLV 2026: $1.750.905.
 * - Topes art. 592 ET: 1.400 UVT ingresos brutos, 4.500 UVT patrimonio bruto
 *   y 1.400 UVT consumos/compras.
 * - Tabla art. 241 ET (renta líquida gravable en UVT).
 * - Renta exenta laboral del 25 %, máximo 790 UVT (art. 206-10 ET).
 * - Deducciones (vivienda, salud prepagada, dependientes): máximo 1.340 UVT.
 *
 * Los valores son parámetros editables en la app: si cambia la ley o la UVT,
 * se actualizan en Ajustes / Impuestos sin tocar código.
 */

export const TAX_RULES_2026 = {
  uvt: 5_237_400, // $52.374 en centavos
  smmlv: 175_090_500, // $1.750.905 en centavos
  incomeThresholdUvt: 1_400,
  assetsThresholdUvt: 4_500,
  consumptionThresholdUvt: 1_400,
  exemptRatePct: 25,
  exemptCapUvt: 790,
  deductionsCapUvt: 1_340,
  maxContributionSmmlv: 25,
} as const;

/* ------------------------------------------------------------------ */
/* Aportes a seguridad social                                          */
/* ------------------------------------------------------------------ */

/**
 * Fondo de Solidaridad Pensional (art. 27 Ley 100 de 1993).
 * Se calcula sobre el ingreso base de cotización (IBC) en SMMLV.
 */
export function solidarityRatePct(ibcSmmlv: number): number {
  if (!Number.isFinite(ibcSmmlv) || ibcSmmlv <= 4) return 0;
  if (ibcSmmlv <= 16) return 1;
  if (ibcSmmlv <= 17) return 1.2;
  if (ibcSmmlv <= 18) return 1.4;
  if (ibcSmmlv <= 19) return 1.6;
  if (ibcSmmlv <= 20) return 1.8;
  return 2;
}

export type SalaryInput = {
  gross: number; // sueldo bruto mensual (centavos)
  /**
   * Auxilios mensuales (transporte, alimentación, voluntarios): plata que te
   * llega cada mes pero NO cotiza salud/pensión/solidaridad (Ley 100 art. 15
   * excluye el auxilio de transporte del IBC). Sí es pago laboral para renta.
   */
  auxiliaries?: number;
  healthPct?: number; // 4 por defecto
  pensionPct?: number; // 4 por defecto
  solidarityPct?: number | "auto"; // "auto" según SMMLV
  other?: number; // otros descuentos mensuales (centavos)
  smmlv?: number; // SMMLV en centavos
};

export type SalaryBreakdown = {
  gross: number;
  auxiliaries: number;
  contributionBase: number;
  capped: boolean;
  ibcSmmlv: number;
  healthPct: number;
  health: number;
  pensionPct: number;
  pension: number;
  solidarityPct: number;
  solidarity: number;
  other: number;
  totalDeductions: number;
  net: number;
};

export function computeSalary(input: SalaryInput): SalaryBreakdown {
  const gross = Math.max(0, Math.round(input.gross));
  const smmlv = Math.max(1, Math.round(input.smmlv ?? TAX_RULES_2026.smmlv));
  const healthPct = Math.max(0, input.healthPct ?? 4);
  const pensionPct = Math.max(0, input.pensionPct ?? 4);
  const other = Math.max(0, Math.round(input.other ?? 0));

  // Salud y pensión se cotizan sobre un IBC máximo de 25 SMMLV.
  const contributionBase = Math.min(
    gross,
    smmlv * TAX_RULES_2026.maxContributionSmmlv,
  );
  const ibcSmmlv = contributionBase / smmlv;
  const solidarityPct =
    input.solidarityPct === undefined || input.solidarityPct === "auto"
      ? solidarityRatePct(ibcSmmlv)
      : Math.max(0, input.solidarityPct);

  const health = Math.round((contributionBase * healthPct) / 100);
  const pension = Math.round((contributionBase * pensionPct) / 100);
  const solidarity = Math.round((contributionBase * solidarityPct) / 100);
  const totalDeductions = health + pension + solidarity + other;
  const auxiliaries = Math.max(0, Math.round(input.auxiliaries ?? 0));

  return {
    gross,
    auxiliaries,
    contributionBase,
    capped: gross > contributionBase,
    ibcSmmlv,
    healthPct,
    health,
    pensionPct,
    pension,
    solidarityPct,
    solidarity,
    other,
    totalDeductions,
    // Los auxilios no sufren descuentos de ley: llegan enteros al bolsillo.
    net: Math.max(0, gross - totalDeductions + auxiliaries),
  };
}

/* ------------------------------------------------------------------ */
/* Impuesto de renta                                                   */
/* ------------------------------------------------------------------ */

export type TaxBracket = {
  fromUvt: number;
  toUvt: number | null;
  ratePct: number;
  accumulatedUvt: number;
};

/** Tabla del artículo 241 del Estatuto Tributario. */
export const RENTA_BRACKETS: TaxBracket[] = [
  { fromUvt: 0, toUvt: 1_090, ratePct: 0, accumulatedUvt: 0 },
  { fromUvt: 1_090, toUvt: 1_700, ratePct: 19, accumulatedUvt: 0 },
  { fromUvt: 1_700, toUvt: 4_100, ratePct: 28, accumulatedUvt: 116 },
  { fromUvt: 4_100, toUvt: 8_670, ratePct: 33, accumulatedUvt: 788 },
  { fromUvt: 8_670, toUvt: 18_970, ratePct: 35, accumulatedUvt: 2_296 },
  { fromUvt: 18_970, toUvt: null, ratePct: 39, accumulatedUvt: 5_901 },
];

export function taxBracketFor(baseUvt: number): TaxBracket {
  const safe = Math.max(0, baseUvt);
  for (const bracket of RENTA_BRACKETS) {
    if (bracket.toUvt === null || safe <= bracket.toUvt) return bracket;
  }
  return RENTA_BRACKETS[RENTA_BRACKETS.length - 1];
}

/** Impuesto en UVT para una base gravable expresada en UVT. */
export function taxInUvt(baseUvt: number): number {
  const safe = Math.max(0, baseUvt);
  const bracket = taxBracketFor(safe);
  if (bracket.ratePct === 0) return 0;
  return (
    bracket.accumulatedUvt +
    ((safe - bracket.fromUvt) * bracket.ratePct) / 100
  );
}

export type TaxInput = {
  grossAnnual: number; // ingresos brutos anuales (centavos)
  contributionsAnnual?: number; // aportes obligatorios salud + pensión + FSP
  deductionsAnnual?: number; // deducciones (vivienda, salud prepagada, dependientes)
  uvt?: number; // UVT en centavos
};

export type TaxEstimate = {
  grossAnnual: number;
  contributionsAnnual: number;
  afterContributions: number;
  exempt25: number;
  exemptCap: number;
  deductionsApplied: number;
  deductionsCap: number;
  combinedCap: number;
  benefitsCapped: boolean;
  taxableBase: number;
  taxableBaseUvt: number;
  tax: number;
  monthlyRetention: number;
  effectiveRatePct: number;
  marginalRatePct: number;
  bracket: TaxBracket;
};

export function estimateIncomeTax(input: TaxInput): TaxEstimate {
  const uvt = Math.max(1, Math.round(input.uvt ?? TAX_RULES_2026.uvt));
  const grossAnnual = Math.max(0, Math.round(input.grossAnnual));
  const contributionsAnnual = Math.min(
    Math.max(0, Math.round(input.contributionsAnnual ?? 0)),
    grossAnnual,
  );
  const afterContributions = Math.max(0, grossAnnual - contributionsAnnual);

  // Renta exenta del 25 % (art. 206-10 ET), con tope individual de 790 UVT.
  const exemptCap = TAX_RULES_2026.exemptCapUvt * uvt;
  const exemptRequested = Math.min(
    (afterContributions * TAX_RULES_2026.exemptRatePct) / 100,
    exemptCap,
  );

  // Límite conjunto del art. 336 ET: rentas exentas + deducciones no pueden
  // superar el 40 % del ingreso neto ni 1.340 UVT al año.
  const combinedCap = Math.min(
    afterContributions * 0.4,
    TAX_RULES_2026.deductionsCapUvt * uvt,
  );
  const exempt25 = Math.min(exemptRequested, combinedCap);
  const deductionsRequested = Math.max(0, Math.round(input.deductionsAnnual ?? 0));
  const deductionsApplied = Math.min(
    deductionsRequested,
    Math.max(0, combinedCap - exempt25),
  );
  const benefitsCapped =
    exemptRequested + deductionsRequested > combinedCap + 1;

  const taxableBase = Math.max(
    0,
    Math.round(afterContributions - exempt25 - deductionsApplied),
  );
  const taxableBaseUvt = taxableBase / uvt;
  const bracket = taxBracketFor(taxableBaseUvt);
  const tax = Math.round(taxInUvt(taxableBaseUvt) * uvt);

  return {
    grossAnnual,
    contributionsAnnual,
    afterContributions,
    exempt25: Math.round(exempt25),
    exemptCap: Math.round(exemptCap),
    deductionsApplied: Math.round(deductionsApplied),
    deductionsCap: Math.round(TAX_RULES_2026.deductionsCapUvt * uvt),
    combinedCap: Math.round(combinedCap),
    benefitsCapped,
    taxableBase,
    taxableBaseUvt,
    tax,
    monthlyRetention: Math.round(tax / 12),
    effectiveRatePct: grossAnnual > 0 ? (tax / grossAnnual) * 100 : 0,
    marginalRatePct: bracket.ratePct,
    bracket,
  };
}

/* ------------------------------------------------------------------ */
/* Obligación de declarar (art. 592 ET)                                */
/* ------------------------------------------------------------------ */

export type ThresholdKind = "income" | "assets" | "consumption";

export type ThresholdCheck = {
  kind: ThresholdKind;
  label: string;
  hint: string;
  amount: number;
  threshold: number;
  ratioPct: number;
  exceeded: boolean;
  gap: number;
  amountUvt: number;
  thresholdUvt: number;
};

export type DeclarationStatus = {
  mustDeclare: boolean;
  nearLimit: boolean;
  checks: ThresholdCheck[];
  exceeded: ThresholdCheck[];
};

function buildCheck(
  kind: ThresholdKind,
  label: string,
  hint: string,
  amount: number,
  uvt: number,
  thresholdUvt: number,
): ThresholdCheck {
  const safeAmount = Math.max(0, Math.round(amount));
  const safeUvt = Math.max(1, Math.round(uvt));
  const threshold = thresholdUvt * safeUvt;
  const exceeded = safeAmount > threshold;
  return {
    kind,
    label,
    hint,
    amount: safeAmount,
    threshold,
    ratioPct: threshold > 0 ? (safeAmount / threshold) * 100 : 0,
    exceeded,
    gap: threshold - safeAmount,
    amountUvt: safeAmount / safeUvt,
    thresholdUvt,
  };
}

export function declarationStatus(input: {
  grossAnnual: number;
  assets: number;
  consumption: number;
  uvt?: number;
  incomeThresholdUvt?: number;
  assetsThresholdUvt?: number;
  consumptionThresholdUvt?: number;
}): DeclarationStatus {
  const uvt = Math.max(1, Math.round(input.uvt ?? TAX_RULES_2026.uvt));
  const checks = [
    buildCheck(
      "income",
      "Ingresos brutos del año",
      "Salario, primas, bonos y otros ingresos antes de descuentos.",
      input.grossAnnual,
      uvt,
      input.incomeThresholdUvt ?? TAX_RULES_2026.incomeThresholdUvt,
    ),
    buildCheck(
      "assets",
      "Patrimonio bruto",
      "Cuentas, inversiones, casa, carro y demás bienes (sin restar deudas).",
      input.assets,
      uvt,
      input.assetsThresholdUvt ?? TAX_RULES_2026.assetsThresholdUvt,
    ),
    buildCheck(
      "consumption",
      "Compras y consumos del año",
      "Estimado con tus gastos personales de los últimos 12 meses.",
      input.consumption,
      uvt,
      input.consumptionThresholdUvt ?? TAX_RULES_2026.consumptionThresholdUvt,
    ),
  ];

  const exceeded = checks.filter((check) => check.exceeded);
  const nearLimit = checks.some((check) => !check.exceeded && check.ratioPct >= 85);

  return {
    mustDeclare: exceeded.length > 0,
    nearLimit,
    checks,
    exceeded,
  };
}

/* ------------------------------------------------------------------ */
/* Proyección hasta el tope                                            */
/* ------------------------------------------------------------------ */

export type ThresholdProjectionRow = {
  year: number;
  amount: number;
  threshold: number;
  amountUvt: number;
  crossed: boolean;
};

/**
 * Proyecta en qué año los ingresos anuales superan el tope, asumiendo que el
 * salario y la UVT crecen a ritmos distintos. Si la UVT crece igual o más
 * rápido, el tope se aleja y puede que nunca se alcance.
 */
export function projectThreshold(input: {
  currentAnnual: number;
  thresholdUvt: number;
  uvt: number;
  salaryGrowthPct: number;
  uvtGrowthPct: number;
  maxYears?: number;
}): { rows: ThresholdProjectionRow[]; years: number | null } {
  const maxYears = Math.max(1, Math.min(50, input.maxYears ?? 30));
  const salaryFactor = 1 + input.salaryGrowthPct / 100;
  const uvtFactor = 1 + input.uvtGrowthPct / 100;

  let amount = Math.max(0, input.currentAnnual);
  let uvt = Math.max(1, input.uvt);
  const rows: ThresholdProjectionRow[] = [];

  for (let year = 1; year <= maxYears; year += 1) {
    amount *= salaryFactor;
    uvt *= uvtFactor;
    const threshold = input.thresholdUvt * uvt;
    const crossed = amount > threshold;
    rows.push({
      year,
      amount: Math.round(amount),
      threshold: Math.round(threshold),
      amountUvt: amount / uvt,
      crossed,
    });
    if (crossed) break;
  }

  return {
    rows,
    years: rows.find((row) => row.crossed)?.year ?? null,
  };
}
