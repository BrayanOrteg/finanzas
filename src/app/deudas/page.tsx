import { CreditCard } from "lucide-react";
import { getAccounts, getDebtOverview, getFamilyMemberRefs } from "@/lib/queries";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { DebtDialog } from "@/components/debts/debt-dialog";
import { DebtsBoard } from "@/components/debts/debts-board";
import { PayoffSimulator } from "@/components/debts/payoff-simulator";

export default function DebtsPage() {
  const accounts = getAccounts();
  const members = getFamilyMemberRefs();
  const overview = getDebtOverview();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Deudas"
        description="Amortización real, intereses y un plan concreto para quedar libre."
      >
        <DebtDialog accounts={accounts} members={members} />
      </PageHeader>

      {overview.items.length === 0 && overview.accounts.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title="No tienes deudas registradas"
          description="Agrega tarjetas, créditos o préstamos familiares para calcular cuotas, intereses y tu fecha de libertad financiera."
          action={<DebtDialog accounts={accounts} members={members} />}
        />
      ) : (
        <>
          <DebtsBoard overview={overview} accounts={accounts} members={members} />

          <PayoffSimulator
            debts={overview.items.map((debt) => ({
              id: debt.id,
              name: debt.name,
              balance: debt.currentBalance,
              rateEa: debt.annual_rate_ea,
              payment: debt.payment,
            }))}
          />

          <div className="rounded-2xl border border-border bg-card/50 p-4 text-[10px] leading-relaxed text-muted-foreground">
            <strong className="text-foreground">Cómo se calcula:</strong> el saldo actual de cada
            deuda se obtiene desde la fecha de inicio con el sistema de amortización francés y la
            tasa EA. Si el saldo de tu banco no coincide, ajusta el capital, la fecha de inicio o
            la cuota en <em>Editar deuda</em>. Los intereses restantes son una proyección, no una
            obligación contractual.
            <br />
            <br />
            <strong className="text-foreground">Una plata, una sola vez:</strong> si vinculas una
            deuda a la cuenta donde ya vive ese saldo, marca{" "}
            <em>“Esta deuda ya está reflejada en el saldo de la cuenta”</em>. Así el saldo de la
            cuenta es el que suma al total de deuda y la deuda queda solo como plan de pago. Si
            no la marcas, manda la amortización de la deuda y el saldo de esa cuenta se excluye
            del total.
          </div>
        </>
      )}
    </div>
  );
}
