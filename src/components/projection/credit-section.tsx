"use client";

import { Gauge, Plus } from "lucide-react";
import { creditImpact, type RiskTone } from "@/lib/finance/capacity";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney, formatPercent } from "@/lib/finance/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** Un crédito nuevo de un escenario activo (préstamo o compra a cuotas). */
export type CreditScenario = {
  id: string;
  title: string;
  color: string;
  /** Primera cuota completa. */
  installment: number;
  rateEa: number;
  termMonths: number;
};

const TONE_TEXT: Record<RiskTone, string> = {
  positive: "text-positive",
  info: "text-info",
  warning: "text-warning",
  negative: "text-negative",
};

function Row({ label, value, strong = false }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 text-sm ${strong ? "font-semibold" : ""}`}>
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

/**
 * Capacidad de endeudamiento dentro de Proyección. Sin un crédito en los
 * escenarios activos: el % de endeudamiento de hoy y la cuota máxima que cabe.
 * Con uno: "¿Me lo aprobarían?" (el % antes y después contra tu límite) y
 * "¿Me alcanza?" (el día más apretado del escenario).
 */
export function CreditSection({
  capacity,
  credits,
  tightest,
  firstNegative,
  today,
  onTryCredit,
}: {
  capacity: { netIncome: number; existingInstallments: number; dtiLimit: number };
  credits: CreditScenario[];
  /** Día más apretado con los escenarios activos. */
  tightest: { date: string; balance: number };
  firstNegative: string | null;
  today: string;
  onTryCredit: () => void;
}) {
  const { netIncome, existingInstallments, dtiLimit } = capacity;
  const reference = credits[0];
  const impact = creditImpact({
    netIncome,
    existingInstallments,
    dtiLimit,
    newInstallments: credits.reduce((sum, credit) => sum + credit.installment, 0),
    annualRateEa: reference?.rateEa ?? 0,
    termMonths: reference?.termMonths ?? 1,
  });
  const { dtiAfter, fits, riskBefore: riskNow, riskAfter } = impact;
  const result = { currentDti: impact.dtiBefore, maxInstallment: impact.maxInstallment, maxPrincipal: impact.maxPrincipal };

  return (
    <Card id="credito" className="scroll-mt-20">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-info" />
            Crédito
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Tu capacidad de endeudamiento. Para probar un crédito, agrégalo como escenario.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={onTryCredit}>
          <Plus className="h-3.5 w-3.5" />
          Probar un crédito
        </Button>
      </CardHeader>
      <CardContent>
        {netIncome <= 0 ? (
          <p className="rounded border border-warning/20 bg-warning/5 px-3 py-2 text-xs text-warning">
            No hay ingresos registrados ni "Ingreso mensual" en Ajustes: sin ingreso no se puede calcular
            el endeudamiento.
          </p>
        ) : !credits.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Row
                label="Endeudamiento hoy"
                value={
                  <span className={TONE_TEXT[riskNow.tone]}>
                    {formatPercent(result.currentDti)} · {riskNow.label}
                  </span>
                }
              />
              <Row label="Tu límite (Ajustes)" value={formatPercent(dtiLimit)} />
              <Row label="Cuotas de hoy" value={formatMoney(existingInstallments)} />
              <Row label="Ingreso mensual" value={formatMoney(netIncome)} />
            </div>
            <div className="rounded-lg border border-border bg-background/40 p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Cuota máxima que cabe en tu límite
              </p>
              <p className="tabular mt-1 text-xl font-semibold">{formatMoney(result.maxInstallment)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{riskNow.description}</p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-border bg-background/40 p-3">
              <p className="mb-1 flex items-center justify-between gap-2 font-medium">
                ¿Me lo aprobarían?
                <Badge tone={fits ? "positive" : "negative"}>{fits ? "Dentro del límite" : "Pasa tu límite"}</Badge>
              </p>
              {credits.map((credit) => (
                <Row
                  key={credit.id}
                  label={`Cuota de ${credit.title}`}
                  value={
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: credit.color }} />
                      {formatMoney(credit.installment)}
                    </span>
                  }
                />
              ))}
              <Row
                label="Endeudamiento antes"
                value={
                  <span className={TONE_TEXT[riskNow.tone]}>
                    {formatPercent(result.currentDti)} · {riskNow.label}
                  </span>
                }
              />
              <Row
                label="Endeudamiento después"
                strong
                value={
                  <span className={TONE_TEXT[riskAfter.tone]}>
                    {formatPercent(dtiAfter)} · {riskAfter.label}
                  </span>
                }
              />
              <Row label="Tu límite (Ajustes)" value={formatPercent(dtiLimit)} />
              <div className="mt-2 border-t border-border pt-2">
                <Row label="Cuota máxima que cabe hoy" value={formatMoney(result.maxInstallment)} />
                <Row
                  label={`Monto equivalente (${reference.rateEa} % EA, ${reference.termMonths} ${reference.termMonths === 1 ? "mes" : "meses"})`}
                  value={formatMoney(result.maxPrincipal)}
                />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                Endeudamiento = cuotas al mes ÷ ingreso ({formatMoney(netIncome)}). Es una aproximación:
                el banco puede usar tu ingreso certificado.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background/40 p-3">
              <p className="mb-1 flex items-center justify-between gap-2 font-medium">
                ¿Me alcanza?
                <Badge tone={firstNegative ? "negative" : "positive"}>
                  {firstNegative ? "Te falta plata" : "Te alcanza"}
                </Badge>
              </p>
              <p className={`tabular text-2xl font-semibold ${tightest.balance < 0 ? "text-negative" : ""}`}>
                {formatMoney(tightest.balance)}
              </p>
              <p className="text-xs text-muted-foreground">
                Día más apretado con los escenarios activos:{" "}
                {tightest.date <= today ? "hoy" : formatDate(tightest.date, "d MMM yyyy")}.
              </p>
              <p className="mt-3 text-sm">
                {firstNegative
                  ? `El ${formatDate(firstNegative, "d MMM yyyy")} el saldo baja de cero: ese día no te alcanzaría para lo que sale.`
                  : "El saldo no baja de cero en todo el horizonte, contando día a día."}
              </p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
