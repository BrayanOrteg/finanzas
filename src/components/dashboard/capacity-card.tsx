import Link from "next/link";
import { Gauge } from "lucide-react";
import { computeCapacity } from "@/lib/finance/capacity";
import { formatMoney, formatNumber, formatPercent } from "@/lib/finance/money";
import { DEFAULT_DEBT_RATE_EA } from "@/lib/finance/card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export function CapacityCard({
  netIncome,
  existingInstallments,
  dtiLimit,
  totalDebtBalance,
}: {
  netIncome: number;
  existingInstallments: number;
  dtiLimit: number;
  totalDebtBalance: number;
}) {
  const result = computeCapacity({
    netIncome,
    existingInstallments,
    maxDtiPct: dtiLimit,
    annualRateEa: DEFAULT_DEBT_RATE_EA,
    termMonths: 60,
    totalDebtBalance,
  });

  const tone =
    result.risk.tone === "positive"
      ? "positive"
      : result.risk.tone === "warning"
        ? "warning"
        : result.risk.tone === "negative"
          ? "negative"
          : "info";

  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-info" />
            Capacidad de endeudamiento
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">Con tu ingreso y cuotas actuales</p>
        </div>
        <Link href="/capacidad">
          <Button variant="ghost" size="sm">
            Calcular
          </Button>
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">DTI actual</p>
            <p className="tabular mt-0.5 text-xl font-semibold">{formatPercent(result.currentDti)}</p>
          </div>
          <Badge tone={tone}>{result.risk.label}</Badge>
        </div>
        <div>
          <Progress
            value={result.currentDti}
            tone={tone === "positive" ? "primary" : tone}
            className="h-2"
          />
          <p className="mt-1 text-[10px] text-muted-foreground">
            Límite recomendado: {formatPercent(dtiLimit, 0)} del ingreso
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg border border-border bg-background/40 p-2.5">
            <p className="text-[10px] text-muted-foreground">Cuota disponible</p>
            <p className="tabular mt-0.5 font-medium text-positive">
              {formatMoney(result.maxInstallment)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background/40 p-2.5">
            <p className="text-[10px] text-muted-foreground">Cupo estimado</p>
            <p className="tabular mt-0.5 font-medium">{formatMoney(result.maxPrincipal)}</p>
          </div>
        </div>
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Estimado con tasa {formatNumber(DEFAULT_DEBT_RATE_EA, 1)}% EA a 60 meses. Ajusta los supuestos en la calculadora.
        </p>
      </CardContent>
    </Card>
  );
}
