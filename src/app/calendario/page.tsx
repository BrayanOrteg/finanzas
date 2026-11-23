import { getAccounts, getCalendarData, getCategories, getFamilyMemberRefs } from "@/lib/queries";
import { nowMonthKey } from "@/lib/finance/dates";
import { PageHeader } from "@/components/ui/page-header";
import { MonthPicker } from "@/components/layout/month-picker";
import { CalendarView } from "@/components/calendar/calendar-view";

export const metadata = { title: "Calendario" };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const params = await searchParams;
  const month =
    params.mes && /^\d{4}-\d{2}$/.test(params.mes) ? params.mes : nowMonthKey();
  const data = getCalendarData(month);
  const accounts = getAccounts();
  const categories = getCategories();
  const familyMembers = getFamilyMemberRefs();

  return (
    <div>
      <PageHeader
        title="Calendario"
        description="Fechas de pago, día de nómina y flujo de caja para saber si te alcanza antes de que llegue el salario."
      >
        <MonthPicker month={month} />
      </PageHeader>
      <CalendarView
        monthName={data.monthName}
        monthStart={data.monthStart}
        events={data.events}
        timeline={data.timeline}
        planning={data.planning}
        accounts={accounts}
        categories={categories}
        familyMembers={familyMembers}
      />
    </div>
  );
}
