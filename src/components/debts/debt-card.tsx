"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CreditCard, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Account, DebtType, FamilyMember } from "@/lib/types";
import type { DebtOverviewItem } from "@/lib/queries";
import { deleteDebt } from "@/lib/actions/debts";
import { formatDate, humanMonthDiff, monthsBetween, nowMonthKey } from "@/lib/finance/dates";
import { formatMoney, formatPercent } from "@/lib/finance/money";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { DebtDialog } from "@/components/debts/debt-dialog";
import { AmortizationDialog } from "@/components/debts/amortization-dialog";
import { SharePayMode } from "@/components/debts/share-pay-mode";
import { SharePaymentDialog } from "@/components/debts/share-payment-dialog";

const TYPE_LABEL: Record<DebtType, string> = {
  credit_card: "Tarjeta de crédito",
  personal_loan: "Crédito personal",
  mortgage: "Hipoteca",
  vehicle: "Vehículo",
  student: "Educativo",
  family: "Familia",
  other: "Otro",
};

export function DebtCard({
  debt,
  accounts,
  members = [],
}: {
  debt: DebtOverviewItem;
  accounts: Account[];
  members?: FamilyMember[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [deleting, setDeleting] = useState(false);

  function handleDelete() {
    if (!window.confirm(`¿Eliminar la deuda "${debt.name}"?`)) return;
    setDeleting(true);
    startTransition(async () => {
      const result = await deleteDebt(debt.id);
      setDeleting(false);
      if (result.ok) {
        toast.success("Deuda eliminada");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  const remainingMonths =
    debt.payoffDate && debt.currentBalance > 0
      ? Math.max(0, monthsBetween(nowMonthKey(), debt.payoffDate.slice(0, 7)))
      : 0;

  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-negative/20 bg-negative/10 text-negative">
            <CreditCard className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{debt.name}</p>
            <p className="truncate text-[10px] text-muted-foreground">
              {debt.lender || TYPE_LABEL[debt.type]}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {debt.accountName ? (
            <Badge tone={debt.counted ? "muted" : "info"}>
              {debt.counted ? "Deuda aparte" : "Ya en la cuenta"}
            </Badge>
          ) : null}
          <Badge tone="warning">{debt.annual_rate_ea}% EA</Badge>
          <DebtDialog
            accounts={accounts}
            members={members}
            initial={debt}
            initialShares={debt.shares}
            trigger={
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Editar">
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            }
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-negative"
            onClick={handleDelete}
            disabled={pending && deleting}
            aria-label="Eliminar"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
          {debt.myBalance < debt.currentBalance ? "Saldo del banco" : "Saldo actual"}
        </p>
        <p className="tabular text-2xl font-semibold">{formatMoney(debt.currentBalance)}</p>
        {debt.myBalance < debt.currentBalance ? (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Tu parte:{" "}
            <span className="tabular font-medium text-foreground">{formatMoney(debt.myBalance)}</span>
          </p>
        ) : null}
        <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
          <span>Pagado {formatPercent(debt.progress, 0)}</span>
          <span>de {formatMoney(debt.principal, { compact: true })}</span>
        </div>
        <Progress value={debt.progress} className="mt-1.5" />
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
        <div className="rounded-lg border border-border bg-background/40 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Cuota mensual</p>
          <p className="tabular mt-0.5 font-medium">{formatMoney(debt.payment + debt.extra_payment)}</p>
        </div>
        <div className="rounded-lg border border-border bg-background/40 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Interés rest.</p>
          <p className="tabular mt-0.5 font-medium text-negative">
            {formatMoney(debt.remainingInterest, { compact: true })}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-background/40 p-2">
          <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Libre en</p>
          <p className="mt-0.5 font-medium">{humanMonthDiff(remainingMonths)}</p>
        </div>
      </div>

      {debt.accountName ? (
        <div
          className={cn(
            "mt-3 rounded-xl border p-2.5 text-[11px] leading-relaxed",
            debt.counted
              ? "border-border bg-background/40"
              : "border-info/25 bg-info/5",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">
              Cuenta:{" "}
              <span className="font-medium text-foreground">{debt.accountName}</span>
            </span>
            <span className="tabular font-medium">
              {formatMoney(Math.abs(debt.accountBalance ?? 0))}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {debt.counted
              ? "Esta deuda suma al total por su amortización y el saldo de la cuenta se excluye, para no contar la misma plata dos veces."
              : "El saldo de la cuenta ya incluye esta plata: la deuda queda como plan de pago (cuota, fecha de liberación e intereses) y no suma otra vez."}
          </p>
        </div>
      ) : null}

      {debt.shares.length > 0 ? (
        <div className="mt-3 rounded-xl border border-info/25 bg-info/5 p-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-medium text-muted-foreground">
              Partes de otras personas
            </p>
            <span className="tabular text-[10px] font-medium text-info">
              Te deben {formatMoney(debt.thirdPartyPending)}
            </span>
          </div>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {debt.shares.map((share) => (
              <div key={share.id} className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">
                  {share.member_name}
                  <span className="text-[10px] text-muted-foreground">
                    {share.share_pct != null
                      ? ` · ${share.share_pct.toFixed(1)}%`
                      : share.total
                        ? ` · ${formatMoney(share.total)}`
                        : ""}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {share.pending && share.pending > 0 ? (
                    <span className="tabular text-[10px]">{formatMoney(share.pending)}</span>
                  ) : null}
                  {share.pending && share.pending > 0 ? (
                    <SharePaymentDialog
                      share={share}
                      accounts={accounts}
                    />
                  ) : (
                    <Badge tone="positive" className="px-1.5 py-0 text-[9px]">
                      Pagado
                    </Badge>
                  )}
                </span>
              </div>
              {share.pending && share.pending > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <SharePayMode share={share} />
                  {share.overdue ? (
                    <span className="tabular text-[10px] text-warning">
                      Vencido {formatMoney(share.overdue)}
                    </span>
                  ) : null}
                </div>
              ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[10px] text-muted-foreground">
          {debt.payoffDate ? `Libre el ${formatDate(debt.payoffDate, "d MMM yyyy")}` : "—"}
        </span>
        <AmortizationDialog debt={debt} />
      </div>
    </Card>
  );
}
