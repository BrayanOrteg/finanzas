import Link from "next/link";
import { HandCoins, Users } from "lucide-react";
import { formatMoney } from "@/lib/finance/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function FamilyCard({
  theyOweMe,
  iOweThem,
  net,
  members,
}: {
  theyOweMe: number;
  iOweThem: number;
  net: number;
  members: number;
}) {
  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-warning" />
            Familia
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {members} {members === 1 ? "persona" : "personas"} en tu círculo
          </p>
        </div>
        <Link href="/familia">
          <Button variant="ghost" size="sm">
            Abrir
          </Button>
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="rounded-xl border border-border bg-background/40 p-3">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Balance neto
          </p>
          <p
            className={`tabular mt-0.5 text-xl font-semibold ${
              net > 0 ? "text-positive" : net < 0 ? "text-negative" : ""
            }`}
          >
            {formatMoney(net, { signed: true })}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {net > 0 ? "A tu favor" : net < 0 ? "Pendiente por pagar" : "Todo en paz"}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg border border-positive/20 bg-positive/5 p-2.5">
            <p className="text-[10px] text-muted-foreground">Me deben</p>
            <p className="tabular mt-0.5 font-medium text-positive">{formatMoney(theyOweMe)}</p>
          </div>
          <div className="rounded-lg border border-negative/20 bg-negative/5 p-2.5">
            <p className="text-[10px] text-muted-foreground">Debo</p>
            <p className="tabular mt-0.5 font-medium text-negative">{formatMoney(iOweThem)}</p>
          </div>
        </div>
        <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <HandCoins className="h-3 w-3" />
          Préstamos informales, abonos y gastos compartidos.
        </p>
      </CardContent>
    </Card>
  );
}
