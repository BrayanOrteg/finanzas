import {
  getDebtSummary,
  getFamilySummary,
  getLiquidBalance,
  getMonthSummary,
  getMonthlyAverages,
  getSettings,
} from "@/lib/queries";
import { isAuthorized, unauthorized } from "@/lib/api-auth";
import { monthLabel, nowMonthKey } from "@/lib/finance/dates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!isAuthorized(request)) return unauthorized();

  const url = new URL(request.url);
  const requested = url.searchParams.get("month");
  const month = requested && /^\d{4}-\d{2}$/.test(requested) ? requested : nowMonthKey();

  const settings = getSettings();
  const summary = getMonthSummary(month);
  const debt = getDebtSummary();
  const family = getFamilySummary();
  const averages = getMonthlyAverages(3);

  return Response.json(
    {
      ok: true,
      month,
      month_label: monthLabel(month),
      profile_name: settings.profile_name ?? "",
      summary,
      liquid: getLiquidBalance(),
      debt: {
        total_balance: debt.totalBalance,
        my_balance: debt.overview.myTotal,
        third_party: debt.overview.thirdPartyTotal,
        third_party_principal: debt.overview.thirdPartyPrincipalTotal,
        unmodeled_other: debt.overview.unmodeledOtherTotal,
        monthly_payment: debt.totalPayment,
        monthly_payment_mine: debt.totalPaymentMine,
        next_payoff: debt.nextPayoff,
        count: debt.items.length,
      },
      family: {
        they_owe_me: family.theyOweMeTotal,
        i_owe_them: family.iOweThem,
        shared_debts: family.sharedPending,
        net: family.net,
        members: family.members.length,
      },
      averages,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
