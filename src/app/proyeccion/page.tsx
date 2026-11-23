import { getAccounts, getDebtSummary, getFamilySummary, getMonthlyAverages } from "@/lib/queries";
import { debtUserFraction } from "@/lib/finance/calendar";
import { PageHeader } from "@/components/ui/page-header";
import { ProjectionView } from "@/components/projection/projection-view";

export default function ProjectionPage() {
  const averages = getMonthlyAverages(3);
  const debt = getDebtSummary();
  const family = getFamilySummary();
  const accounts = getAccounts();
  const liquid = accounts
    .filter((account) => ["cash", "bank", "savings"].includes(account.type))
    .reduce((sum, account) => sum + account.balance, 0);

  // Solo la parte del saldo sin detallar que sí es tuya entra en la proyección.
  const staticDebt = debt.overview.unmodeled.reduce(
    (sum, item) => sum + item.mine,
    0,
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Proyección"
        description="Simula cómo evoluciona tu dinero y tu deuda en los próximos meses."
      />
      <ProjectionView
        defaultIncome={averages.income}
        defaultExpenses={averages.expenses}
        defaultLiquid={liquid}
        familyNet={family.net}
        staticDebt={staticDebt}
        debts={debt.overview.items.map((item) => ({
          id: item.id,
          name: item.name,
          // Solo tu parte: lo asignado a otras personas no es deuda tuya.
          balance: Math.max(
            0,
            item.currentBalance -
              item.shares.reduce((sum, share) => sum + (share.principalPending ?? 0), 0),
          ),
          rateEa: item.annual_rate_ea,
          payment: Math.round(item.payment * debtUserFraction(item)),
        }))}
      />
    </div>
  );
}
