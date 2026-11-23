import Link from "next/link";
import { Target } from "lucide-react";
import type { Budget } from "@/lib/types";
import { formatMoney } from "@/lib/finance/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { CategoryIcon } from "@/components/ui/category-icon";
import { Button } from "@/components/ui/button";

export function BudgetProgress({
  budgets,
  budgeted,
  spent,
}: {
  budgets: Budget[];
  budgeted: number;
  spent: number;
}) {
  const percent = budgeted > 0 ? (spent / budgeted) * 100 : 0;

  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Target className="h-4 w-4 text-primary" />
            Presupuesto del mes
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatMoney(spent)} de {formatMoney(budgeted)} · {percent.toFixed(0)}% usado
          </p>
        </div>
        <Link href="/presupuestos">
          <Button variant="ghost" size="sm">
            Editar
          </Button>
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {budgets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-6 text-center">
            <p className="text-xs text-muted-foreground">
              Aún no tienes presupuestos para este mes.
            </p>
            <Link href="/presupuestos" className="mt-2 inline-block text-xs font-medium text-primary">
              Definir límites por categoría →
            </Link>
          </div>
        ) : (
          budgets
            .slice()
            .sort((a, b) => {
              const pa = a.amount > 0 ? (a.spent ?? 0) / a.amount : 0;
              const pb = b.amount > 0 ? (b.spent ?? 0) / b.amount : 0;
              return pb - pa;
            })
            .slice(0, 6)
            .map((budget) => {
              const usage = budget.amount > 0 ? ((budget.spent ?? 0) / budget.amount) * 100 : 0;
              const tone = usage >= 100 ? "negative" : usage >= 80 ? "warning" : "primary";
              return (
                <div key={budget.id}>
                  <div className="mb-1 flex items-center gap-2 text-[11px]">
                    <CategoryIcon
                      name={budget.category_icon}
                      color={budget.category_color}
                      className="h-3.5 w-3.5"
                    />
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      {budget.category_name}
                    </span>
                    <span className="tabular text-foreground">
                      {formatMoney(budget.spent ?? 0, { compact: true })}
                    </span>
                    <span className="tabular text-muted-foreground">
                      / {formatMoney(budget.amount, { compact: true })}
                    </span>
                  </div>
                  <Progress value={usage} tone={tone} />
                </div>
              );
            })
        )}
      </CardContent>
    </Card>
  );
}
