import { getAccounts, getFamilySummary, getMemberDeletionImpacts, getTransactions } from "@/lib/queries";
import { PageHeader } from "@/components/ui/page-header";
import { FamilyView } from "@/components/family/family-view";
import { FamilyMemberDialog } from "@/components/family/family-member-dialog";
import { FamilyEntryDialog } from "@/components/family/family-entry-dialog";

export default function FamilyPage() {
  const family = getFamilySummary();
  const accounts = getAccounts();
  const { items } = getTransactions({ scope: "family", limit: 25 });

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Familia"
        description="Préstamos, deudas y gastos compartidos, separados de tus finanzas personales."
      >
        <FamilyMemberDialog />
        <FamilyEntryDialog members={family.members} accounts={accounts} />
      </PageHeader>
      <FamilyView
        members={family.members}
        entries={family.entries}
        transactions={items}
        accounts={accounts}
        shares={family.shares}
        deletionImpacts={getMemberDeletionImpacts()}
      />
    </div>
  );
}
