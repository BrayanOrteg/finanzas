import { addMonthsToKey, monthLabel } from "./dates";
import { simulatePayoff, type PayoffDebtInput } from "./payoff";

export type ProjectionInput = {
  startMonth: string;
  months: number;
  liquidBalance: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  familyNet: number;
  incomeGrowthPct: number;
  expenseGrowthPct: number;
  extraDebtPayment: number;
  debts: PayoffDebtInput[];
  /**
   * Saldo de tarjetas/créditos que ya cuenta en la deuda total pero que
   * todavía no tiene cuotas detalladas: se mantiene fijo en la trayectoria.
   */
  staticDebt?: number;
  /** Parte de la deuda que le corresponde a otras personas (no es tuya). */
  thirdPartyDebt?: number;
};

export type ProjectionRow = {
  month: string;
  label: string;
  income: number;
  expenses: number;
  debtPayment: number;
  savings: number;
  liquid: number;
  debtBalance: number;
  netWorth: number;
};

export function buildProjection(input: ProjectionInput): ProjectionRow[] {
  const months = Math.max(1, Math.min(120, Math.round(input.months)));
  const payoff = simulatePayoff(input.debts, input.extraDebtPayment, "avalanche");
  const incomeFactor = 1 + input.incomeGrowthPct / 100;
  const expenseFactor = 1 + input.expenseGrowthPct / 100;

  let liquid = input.liquidBalance;
  const rows: ProjectionRow[] = [];

  for (let index = 0; index < months; index += 1) {
    const month = addMonthsToKey(input.startMonth, index);
    const income = Math.round(input.monthlyIncome * Math.pow(incomeFactor, index));
    const expenses = Math.round(input.monthlyExpenses * Math.pow(expenseFactor, index));
    const debtPayment = payoff.timeline[index]?.payment ?? 0;
    const family = index === 0 ? input.familyNet : 0;
    const savings = income - expenses - debtPayment + family;
    liquid += savings;
    const debtBalance = Math.max(
      0,
      (payoff.timeline[index]?.balance ?? 0) +
        (input.staticDebt ?? 0) -
        (input.thirdPartyDebt ?? 0),
    );

    rows.push({
      month,
      label: monthLabel(month, true),
      income,
      expenses,
      debtPayment,
      savings,
      liquid,
      debtBalance,
      netWorth: liquid - debtBalance,
    });
  }

  return rows;
}
