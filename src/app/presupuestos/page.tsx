import { getBudgets, getCategories } from "@/lib/queries";
import { addMonthsToKey, nowMonthKey } from "@/lib/finance/dates";
import { PageHeader } from "@/components/ui/page-header";
import { MonthPicker } from "@/components/layout/month-picker";
import { BudgetsView } from "@/components/budgets/budgets-view";

export default async function BudgetsPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const params = await searchParams;
  const month =
    params.mes && /^\d{4}-\d{2}$/.test(params.mes) ? params.mes : nowMonthKey();
  const budgets = getBudgets(month);
  const categories = getCategories("expense");

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Presupuestos"
        description="Define cuánto quieres gastar en cada categoría y detecta excesos a tiempo."
      >
        <MonthPicker month={month} />
      </PageHeader>
      <BudgetsView
        month={month}
        previousMonth={addMonthsToKey(month, -1)}
        budgets={budgets}
        categories={categories}
      />
    </div>
  );
}
