import {
  getAccounts,
  getCategories,
  getFamilyMemberRefs,
  getPlanningContext,
  getWishlistItems,
} from "@/lib/queries";
import { PageHeader } from "@/components/ui/page-header";
import { PlanView } from "@/components/plan/plan-view";

export const metadata = { title: "Plan de compras" };

export default async function PlanPage() {
  const context = getPlanningContext();
  const items = getWishlistItems();
  const accounts = getAccounts();
  const categories = getCategories("expense");
  const members = getFamilyMemberRefs();

  return (
    <div>
      <PageHeader
        title="Plan de compras"
        description="Simula compras en efectivo o con tarjeta y mira cómo afectan tu liquidez, tu mes y los siguientes pagos."
      />
      <PlanView
        context={context}
        items={items}
        accounts={accounts}
        categories={categories}
        members={members}
      />
    </div>
  );
}
