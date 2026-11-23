import { getDebtSummary, getMonthlyAverages, getSettings } from "@/lib/queries";
import { PageHeader } from "@/components/ui/page-header";
import { CapacityCalculator } from "@/components/capacity/capacity-calculator";

export default function CapacityPage() {
  const averages = getMonthlyAverages(3);
  const debt = getDebtSummary();
  const settings = getSettings();

  const defaultIncome = averages.income || Number(settings.monthly_income || 0);
  const defaultDti = Number(settings.dti_limit || 30);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Capacidad de endeudamiento"
        description="Cuánto puedes pedir sin comprometer tu estabilidad financiera."
      />
      <CapacityCalculator
        defaultIncome={defaultIncome}
        defaultInstallments={debt.totalPayment}
        defaultDti={defaultDti}
        totalDebtBalance={debt.totalBalance}
      />
    </div>
  );
}
