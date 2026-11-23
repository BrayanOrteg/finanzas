import Link from "next/link";
import { CalendarClock, CreditCard } from "lucide-react";
import type { DebtOverviewItem } from "@/lib/queries";
import { formatMoney } from "@/lib/finance/money";
import { formatDate, humanMonthDiff, monthsBetween, nowMonthKey } from "@/lib/finance/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function DebtCard({
  items,
  totalBalance,
  myTotal,
  thirdPartyPrincipalTotal,
  unmodeledOtherTotal,
  totalPayment,
  totalPaymentMine,
  nextPayoff,
  totalFromAccounts,
  totalFromDebts,
}: {
  items: DebtOverviewItem[];
  totalBalance: number;
  myTotal: number;
  thirdPartyPrincipalTotal: number;
  unmodeledOtherTotal: number;
  totalPayment: number;
  totalPaymentMine: number;
  nextPayoff: string | null;
  totalFromAccounts: number;
  totalFromDebts: number;
}) {
  const counted = items.filter((item) => item.counted);
  const totalPrincipal = counted.reduce((sum, item) => sum + item.principal, 0);
  const paid = Math.max(0, totalPrincipal - counted.reduce((sum, item) => sum + item.currentBalance, 0));
  const progress = totalPrincipal > 0 ? (paid / totalPrincipal) * 100 : 0;

  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-negative" />
            Deudas
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {items.length} {items.length === 1 ? "obligación activa" : "obligaciones activas"}
          </p>
        </div>
        <Link href="/deudas">
          <Button variant="ghost" size="sm">
            Ver plan
          </Button>
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div>
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Tu deuda</p>
          <p className="tabular mt-0.5 text-2xl font-semibold">{formatMoney(myTotal)}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            Banco: {formatMoney(totalBalance)}
            {thirdPartyPrincipalTotal > 0
              ? ` · de otros ${formatMoney(thirdPartyPrincipalTotal)}`
              : ""}
            {unmodeledOtherTotal > 0
              ? ` · sin mapear no tuyo ${formatMoney(unmodeledOtherTotal)}`
              : ""}
          </p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">
            {formatMoney(totalFromAccounts)} en tarjetas/créditos ·{" "}
            {formatMoney(totalFromDebts)} en deudas independientes
          </p>
          <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
            <span>Pagado {formatMoney(paid, { compact: true })}</span>
            <span>{progress.toFixed(0)}%</span>
          </div>
          <Progress value={progress} tone="primary" className="mt-1.5" />
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg border border-border bg-background/40 p-2.5">
            <p className="text-[10px] text-muted-foreground">Cuota mensual</p>
            <p className="tabular mt-0.5 font-medium">{formatMoney(totalPayment)}</p>
            {totalPaymentMine < totalPayment ? (
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                Tu parte: {formatMoney(totalPaymentMine)}
              </p>
            ) : null}
          </div>
          <div className="rounded-lg border border-border bg-background/40 p-2.5">
            <p className="text-[10px] text-muted-foreground">Libre de deudas</p>
            <p className="mt-0.5 text-xs font-medium">
              {nextPayoff ? formatDate(nextPayoff, "MMM yyyy") : "—"}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {items
            .map((debt) => ({
              debt,
              // Solo tu parte: lo asignado a otras personas no es deuda tuya.
              mine: Math.max(
                0,
                debt.currentBalance -
                  debt.shares.reduce((sum, share) => sum + (share.principalPending ?? 0), 0),
              ),
            }))
            .sort((a, b) => b.mine - a.mine)
            .slice(0, 3)
            .map(({ debt, mine }) => (
              <div key={debt.id} className="flex items-center gap-2 text-[11px]">
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{debt.name}</span>
                {!debt.counted ? (
                  <Badge tone="info" className="px-1.5 py-0 text-[9px]">
                    Ya en la cuenta
                  </Badge>
                ) : null}
                <Badge tone="muted">{debt.annual_rate_ea}% EA</Badge>
                <span className="tabular text-foreground">
                  {mine > 0 ? formatMoney(mine, { compact: true }) : "De otro"}
                </span>
              </div>
            ))}
        </div>

        {nextPayoff ? (
          <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <CalendarClock className="h-3 w-3" />
            Faltan {humanMonthDiff(monthsBetween(nowMonthKey(), nextPayoff.slice(0, 7)))} al ritmo
            actual.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
