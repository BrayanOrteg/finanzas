import { eaToMonthlyRate } from "./amortization";

export type CapacityInput = {
  netIncome: number; // centavos / mes
  existingInstallments: number; // centavos / mes
  maxDtiPct: number; // % de endeudamiento máximo permitido
  annualRateEa: number; // % EA del nuevo crédito
  termMonths: number;
  totalDebtBalance?: number;
};

export type RiskTone = "positive" | "info" | "warning" | "negative";

export type CapacityResult = {
  netIncome: number;
  existingInstallments: number;
  currentDti: number;
  maxDti: number;
  maxInstallment: number;
  availableInstallment: number;
  maxPrincipal: number;
  annuityFactor: number;
  monthlyRate: number;
  totalDebtRatio: number;
  risk: { label: string; tone: RiskTone; description: string };
  stress: {
    incomeDrop: number;
    rateIncrease: number;
    maxPrincipal: number;
    maxInstallment: number;
    currentDti: number;
  };
};

export function riskFromDti(dti: number): {
  label: string;
  tone: RiskTone;
  description: string;
} {
  if (dti <= 15) {
    return {
      label: "Excelente",
      tone: "positive",
      description: "Tus obligaciones son bajas frente a tu ingreso. Tienes margen amplio.",
    };
  }
  if (dti <= 25) {
    return {
      label: "Saludable",
      tone: "positive",
      description: "Estás dentro de un rango cómodo. Mantén el ritmo y prioriza ahorro.",
    };
  }
  if (dti <= 35) {
    return {
      label: "Moderado",
      tone: "warning",
      description: "Una parte importante del ingreso está comprometida. Evita nuevas deudas.",
    };
  }
  if (dti <= 45) {
    return {
      label: "Alto",
      tone: "negative",
      description: "Tu ingreso está muy comprometido. Busca consolidar o reducir cuotas.",
    };
  }
  return {
    label: "Crítico",
    tone: "negative",
    description: "El nivel de deuda supera lo sostenible. Prioriza un plan de pago agresivo.",
  };
}

export function computeCapacity(input: CapacityInput): CapacityResult {
  const netIncome = Math.max(0, input.netIncome);
  const existing = Math.max(0, input.existingInstallments);
  const maxDti = Math.max(0, input.maxDtiPct);
  const monthlyRate = eaToMonthlyRate(input.annualRateEa);
  const term = Math.max(1, Math.round(input.termMonths));

  const maxInstallment = Math.max(0, Math.round((netIncome * maxDti) / 100) - existing);
  const annuityFactor =
    monthlyRate === 0
      ? term
      : (1 - Math.pow(1 + monthlyRate, -term)) / monthlyRate;
  const maxPrincipal = Math.round(maxInstallment * annuityFactor);

  const currentDti = netIncome > 0 ? (existing / netIncome) * 100 : 0;
  const totalDebtRatio =
    netIncome > 0 && input.totalDebtBalance
      ? input.totalDebtBalance / (netIncome * 12)
      : 0;

  const stressIncome = netIncome * 0.9;
  const stressRate = input.annualRateEa + 2;
  const stressMonthlyRate = eaToMonthlyRate(stressRate);
  const stressFactor =
    stressMonthlyRate === 0
      ? term
      : (1 - Math.pow(1 + stressMonthlyRate, -term)) / stressMonthlyRate;
  const stressInstallment = Math.max(0, Math.round((stressIncome * maxDti) / 100) - existing);
  const stressPrincipal = Math.round(stressInstallment * stressFactor);

  return {
    netIncome,
    existingInstallments: existing,
    currentDti,
    maxDti,
    maxInstallment,
    availableInstallment: maxInstallment,
    maxPrincipal,
    annuityFactor,
    monthlyRate,
    totalDebtRatio,
    risk: riskFromDti(currentDti),
    stress: {
      incomeDrop: 10,
      rateIncrease: 2,
      maxPrincipal: stressPrincipal,
      maxInstallment: stressInstallment,
      currentDti: stressIncome > 0 ? (existing / stressIncome) * 100 : 0,
    },
  };
}

/**
 * "¿Me lo aprobarían?": el % de endeudamiento antes y después de sumar las
 * cuotas de créditos nuevos, contra el límite, y la cuota máxima que cabe hoy
 * con el monto equivalente a esa tasa y plazo.
 */
export function creditImpact(input: {
  netIncome: number;
  existingInstallments: number;
  dtiLimit: number;
  newInstallments: number;
  annualRateEa: number;
  termMonths: number;
}) {
  const capacity = computeCapacity({
    netIncome: input.netIncome,
    existingInstallments: input.existingInstallments,
    maxDtiPct: input.dtiLimit,
    annualRateEa: input.annualRateEa,
    termMonths: input.termMonths,
  });
  const income = Math.max(0, input.netIncome);
  const dtiAfter =
    income > 0 ? ((Math.max(0, input.existingInstallments) + Math.max(0, input.newInstallments)) / income) * 100 : 0;
  return {
    dtiBefore: capacity.currentDti,
    dtiAfter,
    fits: income > 0 && dtiAfter <= input.dtiLimit,
    riskBefore: riskFromDti(capacity.currentDti),
    riskAfter: riskFromDti(dtiAfter),
    maxInstallment: capacity.maxInstallment,
    maxPrincipal: capacity.maxPrincipal,
  };
}
