"use client";

import { useMemo, useState } from "react";
import { Flame, Snowflake, Sparkles } from "lucide-react";
import { simulatePayoff, type PayoffDebtInput, type PayoffStrategy } from "@/lib/finance/payoff";
import { formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { humanMonthDiff } from "@/lib/finance/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PayoffChart } from "@/components/charts/payoff-chart";

export function PayoffSimulator({ debts }: { debts: PayoffDebtInput[] }) {
  const [extra, setExtra] = useState("0");
  const [strategy, setStrategy] = useState<PayoffStrategy>("avalanche");
  const extraCents = Math.max(0, parseAmountToCents(extra) ?? 0);

  const avalanche = useMemo(
    () => simulatePayoff(debts, extraCents, "avalanche"),
    [debts, extraCents],
  );
  const snowball = useMemo(
    () => simulatePayoff(debts, extraCents, "snowball"),
    [debts, extraCents],
  );
  const active = strategy === "avalanche" ? avalanche : snowball;
  const best = avalanche.totalInterest <= snowball.totalInterest ? "avalanche" : "snowball";
  const difference = Math.abs(avalanche.totalInterest - snowball.totalInterest);

  if (!debts.length) {
    return null;
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Plan para salir de deudas
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Simula abonos extra y compara las dos estrategias clásicas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-background/50 px-2.5 py-1">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Abono extra
            </span>
            <Input
              value={extra}
              onChange={(event) => setExtra(event.target.value)}
              inputMode="decimal"
              className="h-7 w-28 border-0 bg-transparent px-0 text-right text-xs focus:ring-0"
            />
          </div>
          <Tabs value={strategy} onValueChange={(value) => setStrategy(value as PayoffStrategy)}>
            <TabsList>
              <TabsTrigger value="avalanche">
                <Flame className="mr-1 h-3 w-3" />
                Avalancha
              </TabsTrigger>
              <TabsTrigger value="snowball">
                <Snowflake className="mr-1 h-3 w-3" />
                Bola de nieve
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Tiempo</p>
            <p className="mt-0.5 text-sm font-semibold">{humanMonthDiff(active.months)}</p>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Intereses totales
            </p>
            <p className="tabular mt-0.5 text-sm font-semibold text-negative">
              {formatMoney(active.totalInterest)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Pago mensual
            </p>
            <p className="tabular mt-0.5 text-sm font-semibold">
              {formatMoney(active.monthlyPayment)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-background/40 p-3">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Total a pagar
            </p>
            <p className="tabular mt-0.5 text-sm font-semibold">{formatMoney(active.totalPaid)}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <PayoffChart data={active.timeline} />
          </div>
          <div className="flex flex-col gap-3 lg:col-span-2">
            <div className="rounded-xl border border-border bg-background/40 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Comparación de estrategias
              </p>
              <div className="mt-2 flex flex-col gap-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Flame className="h-3 w-3 text-negative" /> Avalancha (mayor tasa)
                  </span>
                  <span className="tabular">{formatMoney(avalanche.totalInterest)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Snowflake className="h-3 w-3 text-info" /> Bola de nieve (menor saldo)
                  </span>
                  <span className="tabular">{formatMoney(snowball.totalInterest)}</span>
                </div>
              </div>
              <p className="mt-2 border-t border-border pt-2 text-[10px] leading-relaxed text-muted-foreground">
                {difference > 0
                  ? `La estrategia ${best === "avalanche" ? "avalancha" : "bola de nieve"} ahorra ${formatMoney(difference)} en intereses.`
                  : "Ambas estrategias cuestan lo mismo con estos datos."}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-background/40 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Orden de pago
              </p>
              <div className="mt-2 flex flex-col gap-1.5">
                {active.order.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">Sin deudas activas.</p>
                ) : (
                  active.order.map((item, index) => (
                    <div key={`${item.id}-${index}`} className="flex items-center gap-2 text-[11px]">
                      <span className="grid h-4 w-4 place-items-center rounded-full bg-muted text-[9px] text-muted-foreground">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {item.name}
                      </span>
                      <Badge tone="muted">mes {item.month}</Badge>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Los abonos extra se aplican al capital después de cubrir las cuotas mínimas. La simulación
          asume que no tomas nuevas deudas y que las tasas se mantienen.
        </p>
      </CardContent>
    </Card>
  );
}
