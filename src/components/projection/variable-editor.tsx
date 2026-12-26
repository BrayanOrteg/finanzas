"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  categoryMonthly,
  type VariableAdjustments,
  type VariableSpending,
} from "@/lib/finance/projection";
import { formatDate } from "@/lib/finance/dates";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/**
 * Gasto variable por categoría: el promedio, un ajuste general en % y un monto
 * mensual por categoría que reemplaza al promedio. Los cambios se ven en vivo en
 * la proyección; "Guardar" los deja como la base (también en el dashboard).
 */
export function VariableEditor({
  spending,
  value,
  onChange,
  dirty,
  pending,
  onSave,
  onDiscard,
}: {
  spending: VariableSpending;
  value: VariableAdjustments;
  onChange: (next: VariableAdjustments) => void;
  dirty: boolean;
  pending: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  // Lo escrito en cada campo, para no reformatear mientras se escribe.
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [globalDraft, setGlobalDraft] = useState<string | null>(null);
  const withoutOverrides: VariableAdjustments = { globalPct: value.globalPct, byCategory: [] };
  const total = spending.categories.reduce(
    (sum, category) => sum + categoryMonthly(category, value, 30),
    0,
  );
  const average = spending.categories.reduce(
    (sum, category) => sum + categoryMonthly(category, { globalPct: 0, byCategory: [] }, 30),
    0,
  );

  function setOverride(categoryId: number, raw: string) {
    setDrafts((current) => ({ ...current, [categoryId]: raw }));
    const cents = raw.trim() === "" ? null : parseAmountToCents(raw);
    const rest = value.byCategory.filter((item) => item.categoryId !== categoryId);
    if (cents === null || cents < 0) {
      onChange({ ...value, byCategory: rest });
      return;
    }
    onChange({ ...value, byCategory: [...rest, { categoryId, monthly: cents }] });
  }

  function clearOverride(categoryId: number) {
    setDrafts((current) => {
      const next = { ...current };
      delete next[categoryId];
      return next;
    });
    onChange({ ...value, byCategory: value.byCategory.filter((item) => item.categoryId !== categoryId) });
  }

  function discard() {
    setDrafts({});
    setGlobalDraft(null);
    onDiscard();
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Gasto variable por categoría</CardTitle>
          {spending.windowDays > 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Promedio de {spending.windowDays} días (desde{" "}
              {formatDate(spending.windowStart ?? "", "d MMM")}). Escribe un monto para cambiar lo
              que esperas gastar al mes en una categoría.
            </p>
          ) : null}
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Ajuste general
          <Input
            type="number"
            inputMode="decimal"
            className="h-8 w-20 text-right"
            value={globalDraft ?? String(value.globalPct)}
            onChange={(event) => {
              setGlobalDraft(event.target.value);
              const pct = Number(event.target.value);
              if (event.target.value.trim() !== "" && Number.isFinite(pct) && pct >= -100 && pct <= 1000) {
                onChange({ ...value, globalPct: pct });
              }
            }}
            onBlur={() => setGlobalDraft(null)}
            aria-label="Ajuste general en porcentaje"
          />
          %
        </label>
      </CardHeader>
      <CardContent>
        {spending.windowDays === 0 ? (
          <p className="rounded border border-warning/20 bg-warning/5 px-3 py-2 text-xs text-warning">
            Todavía no hay gastos para calcular el promedio.
          </p>
        ) : spending.windowDays < 30 ? (
          <p className="mb-2 rounded border border-warning/20 bg-warning/5 px-3 py-2 text-xs text-warning">
            Hay menos de 30 días de historial: el promedio todavía es frágil. Ajusta las categorías
            que sepas que van a cambiar.
          </p>
        ) : null}

        {spending.categories.map((category) => {
          const override = value.byCategory.find((item) => item.categoryId === category.id);
          const suggested = categoryMonthly(category, withoutOverrides, 30);
          return (
            <div
              key={category.id}
              className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 border-b border-border/60 py-2 last:border-0 sm:grid-cols-[1fr_auto_auto]"
            >
              <span className="flex items-center gap-2 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: category.color }} />
                <span>
                  {category.name}
                  <span className="block text-[10px] text-muted-foreground">
                    promedio {formatMoney(categoryMonthly(category, { globalPct: 0, byCategory: [] }, 30))}
                    /mes · este mes {formatMoney(category.spentThisMonth)}
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-1">
                <Input
                  inputMode="decimal"
                  className={`h-8 w-32 text-right ${override ? "border-primary/50" : ""}`}
                  placeholder={centsToInput(suggested)}
                  value={drafts[category.id] ?? (override ? centsToInput(override.monthly) : "")}
                  onChange={(event) => setOverride(category.id, event.target.value)}
                  aria-label={`Gasto mensual esperado en ${category.name}`}
                />
                {override ? (
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground"
                    onClick={() => clearOverride(category.id)}
                    aria-label={`Volver al promedio en ${category.name}`}
                    title="Volver al promedio"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="w-3.5" />
                )}
              </span>
              <span className="tabular hidden w-24 text-right text-sm sm:block">
                {formatMoney(categoryMonthly(category, value, 30))}
              </span>
            </div>
          );
        })}

        {spending.categories.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-sm">
              Total al mes: <span className="tabular font-semibold">{formatMoney(total)}</span>
              {total !== average ? (
                <span className="ml-1 text-xs text-muted-foreground">
                  (promedio {formatMoney(average)})
                </span>
              ) : null}
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={!dirty || pending} onClick={discard}>
                Descartar
              </Button>
              <Button size="sm" disabled={!dirty || pending} onClick={onSave}>
                {pending ? "Guardando…" : "Guardar ajustes"}
              </Button>
            </div>
          </div>
        ) : null}

        {spending.installments.windowTotal > 0 ? (
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Ya se descontaron {formatMoney(spending.installments.windowTotal)} de compras con
            tarjeta que son deudas a cuotas: sus cuotas salen en Cuotas.
          </p>
        ) : null}
        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
          Es consumo: incluye lo que pagas con tarjeta. Sin guardar, los cambios solo se ven aquí.
        </p>
      </CardContent>
    </Card>
  );
}
