"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Budget, Category } from "@/lib/types";
import { copyBudgets, deleteBudget, setBudget } from "@/lib/actions/budgets";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { monthLabel } from "@/lib/finance/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { CategoryIcon } from "@/components/ui/category-icon";

function BudgetRow({
  month,
  category,
  budget,
}: {
  month: string;
  category: Category;
  budget?: Budget;
}) {
  const [value, setValue] = useState(budget ? centsToInput(budget.amount) : "");
  const [syncedFrom, setSyncedFrom] = useState(budget?.amount ?? 0);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const spent = budget?.spent ?? 0;
  const amount = budget?.amount ?? 0;
  const usage = amount > 0 ? (spent / amount) * 100 : 0;
  const remaining = amount - spent;
  const tone = usage >= 100 ? "negative" : usage >= 80 ? "warning" : "primary";

  // El monto cambia sin que el usuario escriba (cambio de mes, "copiar mes
  // anterior"): hay que re-sincronizar el input, o un simple foco+blur guarda
  // el valor viejo en el mes nuevo.
  if (amount !== syncedFrom) {
    setValue(amount > 0 ? centsToInput(amount) : "");
    setSyncedFrom(amount);
  }

  function save() {
    const cents = Math.max(0, parseAmountToCents(value) ?? 0);
    if (cents === amount) return;
    startTransition(async () => {
      const result = await setBudget({ month, categoryId: category.id, amount: cents });
      if (result.ok) {
        toast.success(cents > 0 ? "Presupuesto guardado" : "Presupuesto eliminado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteBudget(month, category.id);
      if (result.ok) {
        setValue("");
        toast.success("Presupuesto eliminado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-2 border-b border-border/60 px-4 py-3 last:border-0 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-background/50">
          <CategoryIcon
            name={category.icon}
            color={category.color}
            className="h-3.5 w-3.5"
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium">{category.name}</p>
          <p className="text-[10px] text-muted-foreground">
            Gastado {formatMoney(spent)}
            {amount > 0
              ? remaining >= 0
                ? ` · quedan ${formatMoney(remaining)}`
                : ` · excedido ${formatMoney(Math.abs(remaining))}`
              : " · sin límite"}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:w-64">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
            $
          </span>
          <Input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onBlur={save}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            inputMode="decimal"
            placeholder="Sin límite"
            aria-label={`Presupuesto de ${category.name}`}
            className="h-8 pl-6 text-right text-xs"
            disabled={pending}
          />
        </div>
        {amount > 0 ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-negative"
            onClick={remove}
            disabled={pending}
            aria-label="Quitar presupuesto"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <span className="grid h-8 w-8 place-items-center text-muted-foreground/40">
            {pending ? <Check className="h-3.5 w-3.5" /> : null}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 sm:w-40">
        <Progress value={usage} tone={tone} className="flex-1" />
        <Badge tone={amount === 0 ? "muted" : tone === "primary" ? "positive" : tone}>
          {amount === 0 ? "—" : `${Math.min(usage, 999).toFixed(0)}%`}
        </Badge>
      </div>
    </div>
  );
}

export function BudgetsView({
  month,
  previousMonth,
  budgets,
  categories,
}: {
  month: string;
  previousMonth: string;
  budgets: Budget[];
  categories: Category[];
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const budgetMap = new Map(budgets.map((budget) => [budget.category_id, budget]));
  const budgeted = budgets.reduce((sum, budget) => sum + budget.amount, 0);
  const spent = budgets.reduce((sum, budget) => sum + (budget.spent ?? 0), 0);
  const remaining = budgeted - spent;
  const percent = budgeted > 0 ? (spent / budgeted) * 100 : 0;

  const ordered = categories
    .slice()
    .sort((a, b) => {
      const hasA = budgetMap.has(a.id) ? 0 : 1;
      const hasB = budgetMap.has(b.id) ? 0 : 1;
      if (hasA !== hasB) return hasA - hasB;
      return a.name.localeCompare(b.name);
    });

  function copyPrevious() {
    startTransition(async () => {
      const result = await copyBudgets(previousMonth, month);
      if (result.ok) {
        toast.success(
          result.data
            ? `${result.data} presupuestos copiados de ${monthLabel(previousMonth).toLowerCase()}`
            : "El mes anterior no tiene presupuestos para copiar",
        );
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-border bg-card/70 p-4">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Presupuestado
          </p>
          <p className="tabular mt-1 text-lg font-semibold">{formatMoney(budgeted)}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card/70 p-4">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Gastado</p>
          <p className="tabular mt-1 text-lg font-semibold text-negative">{formatMoney(spent)}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card/70 p-4">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Disponible</p>
          <p
            className={`tabular mt-1 text-lg font-semibold ${
              remaining >= 0 ? "text-positive" : "text-negative"
            }`}
          >
            {formatMoney(remaining, { signed: true })}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card/70 p-4">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Uso</p>
          <p className="tabular mt-1 text-lg font-semibold">{percent.toFixed(0)}%</p>
          <Progress
            value={percent}
            tone={percent >= 100 ? "negative" : percent >= 80 ? "warning" : "primary"}
            className="mt-1.5"
          />
        </div>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Target className="h-4 w-4 text-primary" />
              Límites por categoría · {monthLabel(month)}
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Escribe un monto y sal del campo para guardar. Deja vacío para quitar el límite.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={copyPrevious} disabled={pending}>
            <Copy className="h-3.5 w-3.5" />
            Copiar mes anterior
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {ordered.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              No hay categorías de gasto activas.
            </div>
          ) : (
            ordered.map((category) => (
              <BudgetRow
                key={category.id}
                month={month}
                category={category}
                budget={budgetMap.get(category.id)}
              />
            ))
          )}
        </CardContent>
      </Card>

      <p className="text-[10px] leading-relaxed text-muted-foreground">
        El porcentaje de uso compara lo gastado en cada categoría (ámbito personal) contra el límite
        definido para {monthLabel(month).toLowerCase()}. Los gastos familiares se controlan en la
        sección Familia.
      </p>
    </div>
  );
}
