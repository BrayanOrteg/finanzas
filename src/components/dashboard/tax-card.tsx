import Link from "next/link";
import { ArrowRight, Receipt } from "lucide-react";
import { formatMoney, formatNumber, formatPercent } from "@/lib/finance/money";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { DeclarationStatus, ThresholdKind } from "@/lib/finance/tax";

const TOPE_LABEL: Record<ThresholdKind, string> = {
  income: "ingresos",
  assets: "patrimonio",
  consumption: "consumos",
};

export function TaxCard({
  configured,
  annualIncome,
  status,
  estimatedTax,
}: {
  configured: boolean;
  annualIncome: number;
  /** Los tres topes del art. 592, igual que en /impuestos. */
  status: DeclarationStatus;
  estimatedTax: number;
}) {
  const { mustDeclare, nearLimit } = status;
  // La barra muestra el tope más cercano (o el más superado).
  const closest = status.checks.reduce((top, check) =>
    check.ratioPct > top.ratioPct ? check : top,
  );
  const ratio = closest.ratioPct;
  const exceededLabels = status.exceeded.map((check) => TOPE_LABEL[check.kind]);
  const tone = mustDeclare ? "negative" : nearLimit ? "warning" : "positive";
  const label = mustDeclare ? "Debes declarar" : nearLimit ? "Cerca del tope" : "No obligado";

  return (
    <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-info/20 bg-info/10 text-info">
          <Receipt className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">Renta 2026</p>
            {configured ? <Badge tone={tone}>{label}</Badge> : null}
          </div>
          {configured ? (
            <>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatMoney(annualIncome)} al año ·{" "}
                {exceededLabels.length > 0
                  ? `Superas el tope de ${exceededLabels.join(", ")}`
                  : `Tope más cercano: ${TOPE_LABEL[closest.kind]}, ${formatNumber(closest.amountUvt, 0)} de ${formatNumber(closest.thresholdUvt, 0)} UVT (${formatPercent(ratio, 0)})`}
              </p>
              <Progress
                className="mt-2 max-w-64"
                value={Math.min(100, ratio)}
                tone={mustDeclare ? "negative" : nearLimit ? "warning" : "primary"}
              />
            </>
          ) : (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Configura tu sueldo bruto en Ajustes para estimar si debes declarar.
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
        {configured ? (
          <div className="text-left sm:text-right">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Impuesto estimado
            </p>
            <p className="text-sm font-semibold">{formatMoney(estimatedTax)}</p>
          </div>
        ) : null}
        <Link href={configured ? "/impuestos" : "/ajustes"}>
          <Button size="sm" variant="outline">
            {configured ? "Ver detalle" : "Configurar"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </div>
    </Card>
  );
}
