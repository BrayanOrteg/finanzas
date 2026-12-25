"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Receipt,
  Save,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import type { Settings } from "@/lib/types";
import { updateSettings } from "@/lib/actions/settings";
import {
  centsToInput,
  formatMoney,
  formatNumber,
  formatPercent,
  parseAmountToCents,
} from "@/lib/finance/money";
import { primaYearAmount, type PrimaReceipts } from "@/lib/finance/benefits";
import { todayISO } from "@/lib/finance/dates";
import {
  computeSalary,
  declarationStatus,
  estimateIncomeTax,
  projectThreshold,
  TAX_RULES_2026,
} from "@/lib/finance/tax";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

function moneyInput(value: string): number {
  return Math.max(0, parseAmountToCents(value) ?? 0);
}

function Row({
  label,
  value,
  hint,
  strong,
  negative,
}: {
  label: string;
  value: string;
  hint?: string;
  strong?: boolean;
  negative?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <div className="min-w-0">
        <p className={strong ? "text-sm font-medium" : "text-xs text-muted-foreground"}>
          {label}
        </p>
        {hint ? <p className="text-[10px] text-muted-foreground/80">{hint}</p> : null}
      </div>
      <span
        className={
          strong
            ? "shrink-0 text-base font-semibold"
            : negative
              ? "shrink-0 text-xs font-medium text-negative"
              : "shrink-0 text-xs font-medium"
        }
      >
        {value}
      </span>
    </div>
  );
}

export function TaxView({
  settings,
  accountAssets,
  annualExpenses,
  primaReceipts,
}: {
  settings: Settings;
  accountAssets: number;
  annualExpenses: number;
  /** Semestres de prima ya recibidos: cuentan por lo que llegó. */
  primaReceipts: PrimaReceipts;
}) {
  const router = useRouter();
  // El año gravable es el año en curso: la prima de abajo también lo usa.
  const baseYear = Number(todayISO().slice(0, 4));
  const [pending, startTransition] = useTransition();

  const [uvt, setUvt] = useState(
    centsToInput(Number(settings.tax_uvt || TAX_RULES_2026.uvt)),
  );
  const [smmlv, setSmmlv] = useState(
    centsToInput(Number(settings.tax_smmlv || TAX_RULES_2026.smmlv)),
  );
  const [otherAssets, setOtherAssets] = useState(
    centsToInput(Number(settings.tax_other_assets || 0)),
  );
  const [deductions, setDeductions] = useState(
    centsToInput(Number(settings.tax_deductions || 0)),
  );
  const [extraAnnual, setExtraAnnual] = useState(
    centsToInput(Number(settings.salary_extra_annual || 0)),
  );
  const [incomeUvt, setIncomeUvt] = useState(settings.tax_income_uvt ?? "1400");
  const [assetsUvt, setAssetsUvt] = useState(settings.tax_assets_uvt ?? "4500");
  const [consumptionUvt, setConsumptionUvt] = useState(
    settings.tax_consumption_uvt ?? "1400",
  );
  const [salaryGrowth, setSalaryGrowth] = useState(settings.tax_salary_growth ?? "5");
  const [uvtGrowth, setUvtGrowth] = useState(settings.tax_uvt_growth ?? "5");

  // Campo vacío o inválido => valor oficial, no 1 centavo. Mismo criterio que
  // los topes en UVT de abajo.
  const uvtCents = moneyInput(uvt) || TAX_RULES_2026.uvt;
  const smmlvCents = moneyInput(smmlv) || TAX_RULES_2026.smmlv;

  const grossMonthlySetting = Number(settings.salary_gross || 0);
  const netMonthlySetting = Number(settings.monthly_income || 0);
  const isProxy = grossMonthlySetting <= 0;
  const grossMonthly = grossMonthlySetting > 0 ? grossMonthlySetting : netMonthlySetting;

  const auxiliaries = Number(settings.salary_auxiliaries || 0);
  const salary = computeSalary({
    gross: grossMonthly,
    auxiliaries,
    healthPct: Number(settings.salary_health_pct || 4),
    pensionPct: Number(settings.salary_pension_pct || 4),
    solidarityPct:
      !settings.salary_solidarity_pct || settings.salary_solidarity_pct === "auto"
        ? "auto"
        : Number(settings.salary_solidarity_pct),
    other: 0,
    smmlv: smmlvCents,
  });

  // La prima es un pago laboral del año en que se recibe, así que entra al ingreso
  // bruto de este cálculo (y se exime dentro del 25 % global del art. 206 num. 10).
  // Las cesantías NO entran: son renta exenta (art. 206 num. 4) a este nivel de ingreso.
  const primaAnnual = primaYearAmount(
    baseYear,
    { grossMonthly, startDate: settings.job_start_date || null },
    undefined,
    primaReceipts,
  );
  const grossAnnual = (grossMonthly + auxiliaries) * 12 + primaAnnual + moneyInput(extraAnnual);
  const contributionsAnnual = (salary.health + salary.pension + salary.solidarity) * 12;
  const assets = accountAssets + moneyInput(otherAssets);

  const status = declarationStatus({
    grossAnnual,
    assets,
    consumption: annualExpenses,
    uvt: uvtCents,
    incomeThresholdUvt: Number(incomeUvt) || TAX_RULES_2026.incomeThresholdUvt,
    assetsThresholdUvt: Number(assetsUvt) || TAX_RULES_2026.assetsThresholdUvt,
    consumptionThresholdUvt:
      Number(consumptionUvt) || TAX_RULES_2026.consumptionThresholdUvt,
  });

  const estimate = estimateIncomeTax({
    grossAnnual,
    contributionsAnnual,
    deductionsAnnual: moneyInput(deductions),
    uvt: uvtCents,
  });

  const incomeCheck = status.checks[0];
  const projection = projectThreshold({
    currentAnnual: grossAnnual,
    thresholdUvt: Number(incomeUvt) || TAX_RULES_2026.incomeThresholdUvt,
    uvt: uvtCents,
    salaryGrowthPct: Number(salaryGrowth) || 0,
    uvtGrowthPct: Number(uvtGrowth) || 0,
    maxYears: 30,
  });

  const verdict = status.mustDeclare
    ? {
        tone: "negative" as const,
        label: "Debes declarar",
        Icon: AlertTriangle,
        text: "Cumples al menos uno de los topes del artículo 592 del Estatuto Tributario.",
      }
    : status.nearLimit
      ? {
          tone: "warning" as const,
          label: "Cerca del tope",
          Icon: Info,
          text: "Todavía no estás obligado, pero estás al 85 % o más de un tope.",
        }
      : {
          tone: "positive" as const,
          label: "No estás obligado",
          Icon: CheckCircle2,
          text: "Con los datos actuales no superas ninguno de los topes.",
        };

  function save() {
    startTransition(async () => {
      const result = await updateSettings({
        tax_uvt: String(uvtCents),
        tax_smmlv: String(smmlvCents),
        tax_other_assets: String(moneyInput(otherAssets)),
        tax_deductions: String(moneyInput(deductions)),
        salary_extra_annual: String(moneyInput(extraAnnual)),
        tax_income_uvt: String(Number(incomeUvt) || TAX_RULES_2026.incomeThresholdUvt),
        tax_assets_uvt: String(Number(assetsUvt) || TAX_RULES_2026.assetsThresholdUvt),
        tax_consumption_uvt: String(
          Number(consumptionUvt) || TAX_RULES_2026.consumptionThresholdUvt,
        ),
        tax_salary_growth: String(Number(salaryGrowth) || 0),
        tax_uvt_growth: String(Number(uvtGrowth) || 0),
      });
      if (result.ok) {
        toast.success("Parámetros guardados");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-background/40 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-info" />
          <p>
            Año gravable <span className="font-medium text-foreground">{baseYear}</span>{" "}
            (declaración en {baseYear + 1}). UVT oficial:{" "}
            <span className="font-medium text-foreground">
              {formatMoney(TAX_RULES_2026.uvt)}
            </span>{" "}
            · Resolución DIAN 000238 de 2025. Si cambia la ley, ajusta los valores abajo.
          </p>
        </div>
        <Button onClick={save} disabled={pending} size="sm" className="shrink-0">
          {pending ? (
            "Guardando…"
          ) : (
            <>
              <Save className="h-3.5 w-3.5" />
              Guardar parámetros
            </>
          )}
        </Button>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>¿Debo declarar renta?</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Basta con superar uno de los tres topes para estar obligado.
            </p>
          </div>
          <Badge tone={verdict.tone} className="gap-1 px-2.5 py-1 text-[11px]">
            <verdict.Icon className="h-3.5 w-3.5" />
            {verdict.label}
          </Badge>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm">{verdict.text}</p>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {status.checks.map((check) => {
              const tone = check.exceeded
                ? "negative"
                : check.ratioPct >= 85
                  ? "warning"
                  : "primary";
              return (
                <div key={check.kind} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium">{check.label}</span>
                    <span
                      className={
                        check.exceeded
                          ? "text-[11px] font-medium text-negative"
                          : "text-[11px] text-muted-foreground"
                      }
                    >
                      {formatPercent(check.ratioPct, 0)}
                    </span>
                  </div>
                  <Progress value={Math.min(100, check.ratioPct)} tone={tone} />
                  <p className="text-[11px] text-muted-foreground">
                    {formatMoney(check.amount)} de {formatMoney(check.threshold)}
                  </p>
                  <p className="text-[10px] leading-snug text-muted-foreground/80">
                    {check.hint}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-border bg-background/40 p-3 text-xs">
            {incomeCheck.exceeded ? (
              <p>
                <span className="font-medium text-negative">Superas el tope de ingresos</span>{" "}
                por {formatMoney(-incomeCheck.gap)} (
                {formatNumber(incomeCheck.amountUvt - incomeCheck.thresholdUvt, 0)} UVT).
              </p>
            ) : (
              <p>
                <span className="font-medium">Te faltan {formatMoney(incomeCheck.gap)}</span>{" "}
                ({formatNumber(incomeCheck.thresholdUvt - incomeCheck.amountUvt, 0)} UVT)
                para el tope de ingresos.
              </p>
            )}
            <p className="mt-1 text-[10px] text-muted-foreground">
              Equivale a {formatNumber(incomeCheck.amountUvt, 0)} UVT de ingresos brutos
              anuales.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tu sueldo del año</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Base para la estimación. El sueldo bruto se configura en tu perfil.
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {isProxy ? (
              <div className="rounded-xl border border-warning/25 bg-warning/5 p-3 text-xs">
                <p className="font-medium text-warning">Falta tu sueldo bruto</p>
                <p className="mt-1 text-muted-foreground">
                  Estoy usando tu ingreso neto como aproximación, así que el impuesto
                  puede quedar subestimado.
                </p>
                <Link
                  href="/ajustes"
                  className="mt-2 inline-block text-[11px] font-medium text-primary"
                >
                  Configurar sueldo bruto →
                </Link>
              </div>
            ) : null}

            <div className="rounded-xl border border-border bg-background/40 p-3">
              <Row label="Sueldo bruto mensual" value={formatMoney(salary.gross)} />
              <Row
                label="Aportes mensuales"
                hint="Salud, pensión y fondo de solidaridad"
                value={`− ${formatMoney(salary.health + salary.pension + salary.solidarity)}`}
                negative
              />
              {salary.auxiliaries > 0 ? (
                <Row
                  label="Auxilios mensuales"
                  hint="No cotizan salud/pensión; sí son ingreso para renta"
                  value={formatMoney(salary.auxiliaries)}
                />
              ) : null}
              <Row label="Neto mensual" value={formatMoney(salary.net)} />
              <div className="my-2 border-t border-border" />
              {primaAnnual > 0 ? (
                <Row
                  label="Prima estimada del año"
                  hint="Calculada en Prestaciones, con tu prorrateo"
                  value={formatMoney(primaAnnual)}
                />
              ) : null}
              <Row
                label="Ingreso bruto anual"
                hint="12 meses + prima + otros pagos"
                value={formatMoney(grossAnnual)}
                strong
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label="Otros pagos del año"
                hint="Bonos, comisiones, honorarios… La prima ya se calcula sola en Prestaciones y las cesantías son exentas: no las pongas aquí."
              >
                <Input
                  value={extraAnnual}
                  onChange={(event) => setExtraAnnual(event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
              <Field
                label="Deducciones anuales"
                hint="Intereses de vivienda, salud prepagada, dependientes."
              >
                <Input
                  value={deductions}
                  onChange={(event) => setDeductions(event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Si recibes prima, súmala en “otros pagos”. La app ya descuenta los aportes
              obligatorios y la renta exenta del 25 %.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Impuesto estimado</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Cálculo anual con la tabla del artículo 241 del Estatuto Tributario.
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Impuesto anual
                </p>
                <p className="mt-1 text-xl font-semibold">{formatMoney(estimate.tax)}</p>
              </div>
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Retención mensual
                </p>
                <p className="mt-1 text-xl font-semibold">
                  {formatMoney(estimate.monthlyRetention)}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-background/40 p-3">
              <Row label="Ingresos brutos anuales" value={formatMoney(estimate.grossAnnual)} />
              <Row
                label="Aportes obligatorios"
                hint="Salud, pensión y solidaridad"
                value={`− ${formatMoney(estimate.contributionsAnnual)}`}
                negative
              />
              <Row
                label="Renta exenta 25 %"
                hint={`Tope: 790 UVT (${formatMoney(estimate.exemptCap)})`}
                value={`− ${formatMoney(estimate.exempt25)}`}
                negative
              />
              <Row
                label="Deducciones"
                hint={`Límite conjunto (40 % / 1.340 UVT): ${formatMoney(estimate.combinedCap)}`}
                value={`− ${formatMoney(estimate.deductionsApplied)}`}
                negative
              />
              <div className="my-2 border-t border-border" />
              <Row
                label="Base gravable"
                hint={`${formatNumber(estimate.taxableBaseUvt, 0)} UVT`}
                value={formatMoney(estimate.taxableBase)}
                strong
              />
              {estimate.benefitsCapped ? (
                <p className="mt-1 rounded-lg border border-warning/25 bg-warning/5 p-2 text-[10px] leading-relaxed text-warning">
                  Tus rentas exentas y deducciones superan el límite del artículo 336 ET
                  (40 % del ingreso neto y 1.340 UVT). Se aplicó el tope.
                </p>
              ) : null}
              <div className="my-2 border-t border-border" />
              <Row label="Impuesto de renta" value={formatMoney(estimate.tax)} strong />
              <Row
                label="Tasa efectiva sobre ingresos"
                value={formatPercent(estimate.effectiveRatePct, 1)}
              />
              <Row
                label="Tarifa marginal"
                hint="Aplica solo al tramo superior de tu base"
                value={formatPercent(estimate.marginalRatePct, 0)}
              />
            </div>

            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Estimación informativa. La retención real depende de tu certificado de
              ingresos y de las deducciones que apliques en la declaración.
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Parámetros de la ley</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Ajústalos cuando la DIAN publique nuevos valores.
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="UVT vigente (pesos)">
                <Input
                  value={uvt}
                  onChange={(event) => setUvt(event.target.value)}
                  inputMode="decimal"
                />
              </Field>
              <Field label="SMMLV vigente (pesos)">
                <Input
                  value={smmlv}
                  onChange={(event) => setSmmlv(event.target.value)}
                  inputMode="decimal"
                />
              </Field>
            </div>
            <Field
              label="Otros activos (patrimonio bruto)"
              hint="Casa, carro, terrenos y bienes que no estén en tus cuentas."
            >
              <Input
                value={otherAssets}
                onChange={(event) => setOtherAssets(event.target.value)}
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Tope ingresos (UVT)">
                <Input
                  value={incomeUvt}
                  onChange={(event) => setIncomeUvt(event.target.value)}
                  inputMode="numeric"
                />
              </Field>
              <Field label="Tope patrimonio (UVT)">
                <Input
                  value={assetsUvt}
                  onChange={(event) => setAssetsUvt(event.target.value)}
                  inputMode="numeric"
                />
              </Field>
              <Field label="Tope consumos (UVT)">
                <Input
                  value={consumptionUvt}
                  onChange={(event) => setConsumptionUvt(event.target.value)}
                  inputMode="numeric"
                />
              </Field>
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Valores por defecto: 1.400 UVT ingresos, 4.500 UVT patrimonio y 1.400 UVT
              consumos (art. 592 ET). Patrimonio registrado en cuentas:{" "}
              {formatMoney(accountAssets)}. Consumos estimados con tus gastos de los
              últimos 12 meses: {formatMoney(annualExpenses)}.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-info" />
              ¿En cuánto tiempo llegas al tope?
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Compara el crecimiento de tu salario con el de la UVT.
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Crecimiento salarial %">
                <Input
                  value={salaryGrowth}
                  onChange={(event) => setSalaryGrowth(event.target.value)}
                  inputMode="decimal"
                />
              </Field>
              <Field label="Crecimiento de la UVT %">
                <Input
                  value={uvtGrowth}
                  onChange={(event) => setUvtGrowth(event.target.value)}
                  inputMode="decimal"
                />
              </Field>
            </div>

            {incomeCheck.exceeded ? (
              <div className="rounded-xl border border-negative/25 bg-negative/5 p-3 text-xs">
                <p className="font-medium text-negative">Ya estás por encima del tope</p>
                <p className="mt-1 text-muted-foreground">
                  Tus ingresos anuales equivalen a{" "}
                  {formatNumber(incomeCheck.amountUvt, 0)} UVT y el tope es{" "}
                  {formatNumber(incomeCheck.thresholdUvt, 0)} UVT.
                </p>
              </div>
            ) : projection.years ? (
              <div className="rounded-xl border border-warning/25 bg-warning/5 p-3 text-xs">
                <p className="font-medium text-warning">
                  Llegarías al tope en {projection.years}{" "}
                  {projection.years === 1 ? "año" : "años"} ({baseYear + projection.years})
                </p>
                <p className="mt-1 text-muted-foreground">
                  Con un salario creciendo {formatPercent(Number(salaryGrowth) || 0, 1)} y
                  una UVT creciendo {formatPercent(Number(uvtGrowth) || 0, 1)} al año.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-positive/25 bg-positive/5 p-3 text-xs">
                <p className="font-medium text-positive">
                  Con estos supuestos no llegarías al tope
                </p>
                <p className="mt-1 text-muted-foreground">
                  La UVT crece igual o más rápido que tu salario, así que el tope se
                  mantiene lejos.
                </p>
              </div>
            )}

            {projection.rows.length > 0 && !incomeCheck.exceeded ? (
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-[11px]">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">Año</th>
                      <th className="px-2 py-1.5 text-right font-medium">Ingreso anual</th>
                      <th className="px-2 py-1.5 text-right font-medium">Tope</th>
                      <th className="px-2 py-1.5 text-right font-medium">UVT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projection.rows.slice(0, 8).map((row) => (
                      <tr
                        key={row.year}
                        className={
                          row.crossed
                            ? "border-t border-border bg-warning/5"
                            : "border-t border-border"
                        }
                      >
                        <td className="px-2 py-1.5">{baseYear + row.year}</td>
                        <td className="px-2 py-1.5 text-right">{formatMoney(row.amount)}</td>
                        <td className="px-2 py-1.5 text-right text-muted-foreground">
                          {formatMoney(row.threshold)}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {formatNumber(row.amountUvt, 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <p className="text-[10px] leading-relaxed text-muted-foreground">
        Esta herramienta es una estimación educativa y no reemplaza la asesoría de un
        contador ni la declaración oficial ante la DIAN. Los topes y la tabla se basan en
        el Estatuto Tributario vigente para el año gravable {baseYear}; verifica siempre
        los valores publicados por la DIAN.
      </p>
    </div>
  );
}
