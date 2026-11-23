import { eaToMonthlyRate } from "./amortization";

export type PayoffDebtInput = {
  id: number;
  name: string;
  balance: number; // centavos
  rateEa: number; // % EA
  payment: number; // cuota mínima mensual en centavos
};

export type PayoffStrategy = "avalanche" | "snowball";

export type PayoffTimelineRow = {
  month: number;
  balance: number;
  interest: number;
  payment: number;
};

export type PayoffResult = {
  months: number;
  totalInterest: number;
  totalPaid: number;
  monthlyPayment: number;
  timeline: PayoffTimelineRow[];
  order: Array<{ id: number; name: string; month: number }>;
  feasible: boolean;
  debts: Array<{ id: number; name: string; initial: number; rateEa: number; payment: number }>;
};

export function simulatePayoff(
  debts: PayoffDebtInput[],
  extraMonthly: number,
  strategy: PayoffStrategy,
  maxMonths = 720,
): PayoffResult {
  type Working = PayoffDebtInput & { interest: number; planned: number };
  const working: Working[] = debts
    .filter((debt) => debt.balance > 0)
    .map((debt) => ({ ...debt, interest: 0, planned: 0 }));

  const initialPayment =
    working.reduce((sum, debt) => sum + debt.payment, 0) + Math.max(0, extraMonthly);
  const order: Array<{ id: number; name: string; month: number }> = [];
  const timeline: PayoffTimelineRow[] = [];
  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;
  let feasible = true;

  while (working.some((debt) => debt.balance > 0) && month < maxMonths) {
    month += 1;
    let budget = Math.max(0, extraMonthly);
    let interestThisMonth = 0;
    let paidThisMonth = 0;

    for (const debt of working) {
      if (debt.balance <= 0) {
        debt.interest = 0;
        debt.planned = 0;
        continue;
      }
      const rate = eaToMonthlyRate(debt.rateEa);
      debt.interest = Math.round(debt.balance * rate);
      const due = debt.balance + debt.interest;
      // Para saldos residuales, la cuota mínima debe liquidar la deuda completa.
      const floor =
        debt.balance < 100
          ? due
          : debt.interest + Math.max(1, Math.round(debt.balance * 0.01));
      debt.planned = Math.min(due, Math.max(debt.payment, floor));
      budget += debt.planned;
    }

    // Primero se cubren las cuotas mínimas (capital + interés).
    for (const debt of working) {
      if (debt.balance <= 0 || debt.planned <= 0) continue;
      const due = debt.balance + debt.interest;
      const paid = Math.min(debt.planned, due, budget);
      budget -= paid;
      const principalPaid = Math.max(0, paid - debt.interest);
      debt.balance = Math.max(0, debt.balance - principalPaid);
      interestThisMonth += debt.interest;
      totalInterest += debt.interest;
      totalPaid += paid;
      paidThisMonth += paid;
      if (debt.balance <= 0) {
        order.push({ id: debt.id, name: debt.name, month });
      }
    }

    // El excedente va 100% a capital de la deuda objetivo. El interés de este
    // mes ya quedó cubierto en el bucle anterior.
    let guard = 0;
    while (budget > 0 && guard < 1000) {
      guard += 1;
      const active = working.filter((debt) => debt.balance > 0);
      if (!active.length) break;
      active.sort((a, b) =>
        strategy === "avalanche" ? b.rateEa - a.rateEa : a.balance - b.balance,
      );
      const target = active[0];
      const paid = Math.min(budget, target.balance);
      budget -= paid;
      target.balance = Math.max(0, target.balance - paid);
      totalPaid += paid;
      paidThisMonth += paid;
      if (target.balance <= 0) {
        order.push({ id: target.id, name: target.name, month });
      }
    }

    const totalBalance = working.reduce((sum, debt) => sum + Math.max(0, debt.balance), 0);
    timeline.push({
      month,
      balance: totalBalance,
      interest: interestThisMonth,
      payment: paidThisMonth,
    });

    if (totalBalance <= 0) break;
    if (month >= maxMonths) feasible = false;
  }

  const totalBalance = working.reduce((sum, debt) => sum + Math.max(0, debt.balance), 0);
  if (totalBalance > 0) feasible = false;

  return {
    months: timeline.length,
    totalInterest,
    totalPaid,
    monthlyPayment: initialPayment,
    timeline,
    order,
    feasible,
    debts: debts.map((debt) => ({
      id: debt.id,
      name: debt.name,
      initial: debt.balance,
      rateEa: debt.rateEa,
      payment: debt.payment,
    })),
  };
}
