import { getDebtSummary, getFamilySummary, getMonthlyAverages, getPlanningContext } from "@/lib/queries";
import { debtsForProjection } from "@/lib/finance/projection";
import { PageHeader } from "@/components/ui/page-header";
import { ProjectionView } from "@/components/projection/projection-view";

export default function ProjectionPage() {
  const averages = getMonthlyAverages(3);
  const debt = getDebtSummary();
  const family = getFamilySummary();
  const { liquid, monthlyIncomeByMonth } = getPlanningContext();
  const { debts, staticDebt } = debtsForProjection(debt.overview.items, debt.overview.unmodeled);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Proyección"
        description="Simula cómo evoluciona tu dinero y tu deuda en los próximos meses."
      />
      <ProjectionView
        // El mes que viene: es el primero completo y no depende de lo ya cobrado.
        defaultIncome={monthlyIncomeByMonth?.[1] ?? averages.income}
        incomeByMonth={monthlyIncomeByMonth}
        defaultExpenses={averages.expenses}
        defaultLiquid={liquid}
        familyNet={family.net}
        staticDebt={staticDebt}
        debts={debts}
      />
    </div>
  );
}
