"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Gauge, Info, ShieldCheck, TrendingDown } from "lucide-react";
import { computeCapacity, type RiskTone } from "@/lib/finance/capacity";
import { DEFAULT_DEBT_RATE_EA } from "@/lib/finance/card";
import { centsToInput, formatMoney, formatPercent, parseAmountToCents } from "@/lib/finance/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

const TONE_TO_BADGE: Record<RiskTone, "positive" | "info" | "warning" | "negative"> = {
  positive: "positive",
  info: "info",
  warning: "warning",
  negative: "negative",
};

const TONE_TO_PROGRESS: Record<RiskTone, "primary" | "info" | "warning" | "negative"> = {
  positive: "primary",
  info: "info",
  warning: "warning",
  negative: "negative",
};

export function CapacityCalculator({
  defaultIncome,
  defaultInstallments,
  defaultDti,
  totalDebtBalance,
}: {
  defaultIncome: number;
  defaultInstallments: number;
  defaultDti: number;
  totalDebtBalance: number;
}) {
  const [income, setIncome] = useState(centsToInput(defaultIncome));
  const [installments, setInstallments] = useState(centsToInput(defaultInstallments));
  const [dti, setDti] = useState(String(defaultDti || 30));
  const [rate, setRate] = useState(String(DEFAULT_DEBT_RATE_EA));
  const [term, setTerm] = useState("60");

  const netIncome = Math.max(0, parseAmountToCents(income) ?? 0);
  const existing = Math.max(0, parseAmountToCents(installments) ?? 0);

  const result = useMemo(
    () =>
      computeCapacity({
        netIncome,
        existingInstallments: existing,
        maxDtiPct: Number(dti) || 30,
        annualRateEa: Number(rate) || 0,
        termMonths: Number(term) || 60,
        totalDebtBalance,
      }),
    [netIncome, existing, dti, rate, term, totalDebtBalance],
  );

  const hasIncome = netIncome > 0;
  const noMargin = hasIncome && result.maxInstallment <= 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-info" />
            Tus datos
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Ajusta los supuestos y mira el resultado en tiempo real.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field
            label="Ingreso neto mensual"
            hint="Lo que realmente recibes después de descuentos."
          >
            <Input
              value={income}
              onChange={(event) => setIncome(event.target.value)}
              inputMode="decimal"
              placeholder="0"
            />
          </Field>
          <Field
            label="Cuotas actuales"
            hint="Suma de cuotas de créditos y tarjetas (sin incluir gastos normales)."
          >
            <Input
              value={installments}
              onChange={(event) => setInstallments(event.target.value)}
              inputMode="decimal"
              placeholder="0"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="% máximo de endeudamiento">
              <Select value={dti} onChange={(event) => setDti(event.target.value)}>
                <option value="20">20% · conservador</option>
                <option value="25">25% · prudente</option>
                <option value="30">30% · bancos Colombia</option>
                <option value="35">35% · flexible</option>
                <option value="40">40% · máximo</option>
              </Select>
            </Field>
            <Field label="Plazo (meses)">
              <Select value={term} onChange={(event) => setTerm(event.target.value)}>
                {[12, 24, 36, 48, 60, 72, 84, 120, 180, 240].map((months) => (
                  <option key={months} value={months}>
                    {months} meses
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Tasa del nuevo crédito (% EA)">
            <Input
              type="number"
              step="0.01"
              min={0}
              value={rate}
              onChange={(event) => setRate(event.target.value)}
            />
          </Field>

          <div className="rounded-xl border border-border bg-background/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <Info className="h-3.5 w-3.5 text-info" />
              Fórmula usada
            </p>
            <p className="mt-1">
              Cuota máxima = ingreso × {formatPercent(Number(dti) || 30, 0)} − cuotas actuales.
            </p>
            <p className="mt-1">
              Cupo máximo = cuota × [1 − (1 + i)^−n] / i, con i = (1 + EA)^(1/12) − 1.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4 lg:col-span-3">
        <Card className="relative overflow-hidden">
          <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>Resultado</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Capacidad estimada con los datos ingresados
              </p>
            </div>
            <Badge tone={TONE_TO_BADGE[result.risk.tone]}>{result.risk.label}</Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Cuota máxima adicional
                </p>
                <p className="tabular mt-1 text-2xl font-semibold text-primary">
                  {formatMoney(result.maxInstallment)}
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">por mes</p>
              </div>
              <div className="rounded-xl border border-border bg-background/40 p-4">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Cupo máximo estimado
                </p>
                <p className="tabular mt-1 text-2xl font-semibold">
                  {formatMoney(result.maxPrincipal)}
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  a {term} meses y {rate}% EA
                </p>
              </div>
            </div>

            {hasIncome ? (
              <p className="rounded-lg border border-border bg-background/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                Con tu ingreso neto de{" "}
                <span className="text-foreground">{formatMoney(netIncome)}</span> y cuotas
                actuales de{" "}
                <span className="text-foreground">{formatMoney(existing)}</span>, podrías asumir
                hasta <span className="text-positive">{formatMoney(result.maxInstallment)}</span>{" "}
                de cuota nueva sin pasar el {formatPercent(Number(dti) || 30, 0)} de DTI. Eso se
                traduce en un cupo aproximado de{" "}
                <span className="text-foreground">{formatMoney(result.maxPrincipal)}</span> a{" "}
                {term} meses al {rate}% EA.
              </p>
            ) : null}

            <div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">DTI actual</span>
                <span className="tabular font-medium">{formatPercent(result.currentDti)}</span>
              </div>
              <Progress
                value={result.currentDti}
                tone={TONE_TO_PROGRESS[result.risk.tone]}
                className="mt-1.5 h-2"
              />
              <p className="mt-1 text-[10px] text-muted-foreground">
                {result.risk.description}
              </p>
            </div>

            {noMargin ? (
              <div className="flex items-start gap-2 rounded-xl border border-negative/25 bg-negative/10 p-3 text-[11px] text-negative">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Con el límite de {formatPercent(Number(dti) || 30, 0)} no tienes margen para una
                  cuota nueva. Reduce deudas o aumenta tu ingreso antes de solicitar crédito.
                </p>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-background/40 p-2.5">
                <p className="text-[10px] text-muted-foreground">Cuotas actuales</p>
                <p className="tabular mt-0.5 font-medium">{formatMoney(result.existingInstallments)}</p>
              </div>
              <div className="rounded-lg border border-border bg-background/40 p-2.5">
                <p className="text-[10px] text-muted-foreground">Obligación total</p>
                <p className="tabular mt-0.5 font-medium">
                  {formatMoney(result.existingInstallments + result.maxInstallment)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background/40 p-2.5">
                <p className="text-[10px] text-muted-foreground">Deuda / ingreso anual</p>
                <p className="tabular mt-0.5 font-medium">
                  {result.totalDebtRatio > 0 ? formatPercent(result.totalDebtRatio * 100, 0) : "—"}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-warning" />
              Prueba de estrés
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Qué pasa si tu ingreso cae 10% y la tasa sube 2 puntos.
            </p>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <TrendingDown className="h-3 w-3" />
                  Cupo en escenario adverso
                </p>
                <p className="tabular mt-1 text-lg font-semibold text-warning">
                  {formatMoney(result.stress.maxPrincipal)}
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Cuota de {formatMoney(result.stress.maxInstallment)} · DTI{" "}
                  {formatPercent(result.stress.currentDti)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Diferencia vs. escenario base
                </p>
                <p className="tabular mt-1 text-lg font-semibold">
                  {formatMoney(result.maxPrincipal - result.stress.maxPrincipal)}
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Menos cupo disponible si el panorama se complica.
                </p>
              </div>
            </div>
            <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
              Esta calculadora es una referencia educativa. Los bancos aplican políticas propias,
              centrales de riesgo y verifican ingresos. No solicites crédito solo porque “te alcanza
              la cuota”: deja margen para imprevistos y ahorro.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
