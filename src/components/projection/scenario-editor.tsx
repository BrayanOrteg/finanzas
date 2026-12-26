"use client";

import { useEffect, useState } from "react";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import type { ScenarioCard, ScenarioDebt, ScenarioOutcome, ScenarioReceivable } from "@/lib/finance/scenarios";
import {
  SCENARIO_COLORS,
  SCENARIO_TYPE_LABELS,
  nextScenarioColor,
  scenarioColor,
  scenarioMonths,
  scenarioSchema,
  scenarioTitle,
  type ProjectionScenario,
} from "@/lib/projection-settings";
import { DEFAULT_DEBT_RATE_EA } from "@/lib/finance/card";
import { formatDate, monthLabel } from "@/lib/finance/dates";
import { formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export type ScenarioType = ProjectionScenario["type"];

const TYPE_LABELS = SCENARIO_TYPE_LABELS;

/**
 * Colores para elegir el de un escenario. El elegido lleva ✓, anillo y queda
 * más grande; los demás se ven atenuados. Al lado, cómo se verá en la leyenda.
 */
function ColorSwatches({
  value,
  name,
  onPick,
}: {
  value: string;
  name: string;
  onPick: (color: string) => void;
}) {
  const selected = value.toLowerCase();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Color del escenario">
        {SCENARIO_COLORS.map((color) => {
          const active = selected === color;
          return (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Color ${color}`}
              title={active ? "Color elegido" : "Elegir este color"}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                active
                  ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                  : "opacity-60 hover:scale-110 hover:opacity-100"
              }`}
              style={{ background: color }}
              onClick={() => onPick(color)}
            >
              {active ? <Check className="h-4 w-4 text-[#111]" strokeWidth={3} /> : null}
            </button>
          );
        })}
      </div>
      <span className="flex items-center gap-2 rounded border border-border bg-background/60 px-2 py-1 text-[11px] text-muted-foreground">
        Así se verá:
        <span className="inline-block h-0.5 w-6 rounded" style={{ background: value }} />
        <span style={{ color: value }}>{name}</span>
      </span>
    </div>
  );
}

/** Lo que se pide desde fuera (por ejemplo "Lo que te deben"): abre el formulario prellenado. */
export type ScenarioDraft = { type: ScenarioType; receivable?: string };

type Form = Record<string, string>;

function emptyForm(type: ScenarioType, month: string, color: string, receivable = "all"): Form {
  return {
    type,
    title: "",
    color,
    month,
    repayMonth: month,
    amount: "",
    name: "",
    direction: "out",
    rateEa: type === "loan" ? String(DEFAULT_DEBT_RATE_EA) : "",
    termMonths: "12",
    paymentDay: "5",
    installments: type === "lend" ? "1" : "3",
    cardId: "",
    debtId: "",
    receivable,
  };
}

const money = (raw: string) => {
  const cents = parseAmountToCents(raw);
  return cents === null ? Number.NaN : cents;
};
const num = (raw: string) => (raw.trim() === "" ? Number.NaN : Number(raw.replace(",", ".")));

function toScenario(form: Form): unknown {
  const base = {
    id: Math.random().toString(36).slice(2, 10),
    active: true,
    title: form.title.trim() || undefined,
    color: form.color,
  };
  switch (form.type as ScenarioType) {
    case "salary":
      return { ...base, type: "salary", from: form.month, monthly: money(form.amount) };
    case "oneoff":
      return {
        ...base,
        type: "oneoff",
        month: form.month,
        amount: money(form.amount),
        name: form.name.trim(),
        direction: form.direction,
      };
    case "loan":
      return {
        ...base,
        type: "loan",
        amount: money(form.amount),
        rateEa: num(form.rateEa),
        termMonths: num(form.termMonths),
        month: form.month,
        paymentDay: num(form.paymentDay),
      };
    case "card_purchase":
      return {
        ...base,
        type: "card_purchase",
        amount: money(form.amount),
        cardId: Number(form.cardId),
        installments: num(form.installments),
        month: form.month,
        rateEa: form.rateEa.trim() === "" ? null : num(form.rateEa),
      };
    case "extra_payment":
      return { ...base, type: "extra_payment", debtId: Number(form.debtId), monthly: money(form.amount) };
    case "lend":
      return {
        ...base,
        type: "lend",
        amount: money(form.amount),
        month: form.month,
        repayMonth: form.repayMonth,
        installments: num(form.installments),
      };
    case "receivable":
      return {
        ...base,
        type: "receivable",
        allDated: form.receivable === "all",
        familyEntryId: /^\d+$/.test(form.receivable) ? Number(form.receivable) : null,
        amount: form.receivable === "amount" ? money(form.amount) : null,
        month: form.receivable === "all" ? null : form.month,
      };
  }
}

/** Una línea que dice qué hace el escenario. */
export function describeScenario(
  scenario: ProjectionScenario,
  refs: { debts: ScenarioDebt[]; cards: ScenarioCard[]; receivables: ScenarioReceivable[] },
): string {
  const month = (key: string) => monthLabel(key, true).toLowerCase();
  switch (scenario.type) {
    case "salary":
      return `Sueldo de ${formatMoney(scenario.monthly)} al mes desde ${month(scenario.from)}`;
    case "oneoff":
      return `${scenario.name}: ${scenario.direction === "in" ? "entran" : "salen"} ${formatMoney(scenario.amount)} en ${month(scenario.month)}`;
    case "loan":
      return `Préstamo de ${formatMoney(scenario.amount)} al ${scenario.rateEa} % EA, ${scenario.termMonths} meses, desde ${month(scenario.month)}`;
    case "card_purchase": {
      const card = refs.cards.find((item) => item.id === scenario.cardId)?.name ?? "tarjeta";
      return `Compra de ${formatMoney(scenario.amount)} con ${card} a ${scenario.installments} cuota${scenario.installments === 1 ? "" : "s"} en ${month(scenario.month)}`;
    }
    case "extra_payment": {
      const debt = refs.debts.find((item) => item.id === scenario.debtId)?.name ?? "deuda";
      return `Abono extra de ${formatMoney(scenario.monthly)} al mes a ${debt}`;
    }
    case "lend":
      return `Presto ${formatMoney(scenario.amount)} en ${month(scenario.month)}; me devuelven ${
        scenario.installments > 1 ? `en ${scenario.installments} cuotas desde` : "en"
      } ${month(scenario.repayMonth)}`;
    case "receivable": {
      if (scenario.allDated) return "Me pagan todo lo que tiene fecha, cada cobro en su fecha";
      const entry = refs.receivables.find((item) => item.id === scenario.familyEntryId);
      const what = entry
        ? `${entry.memberName} me paga ${formatMoney(entry.amount)}${entry.description ? ` (${entry.description})` : ""}`
        : `Me pagan ${formatMoney(scenario.amount ?? 0)}`;
      return `${what} en ${scenario.month ? month(scenario.month) : "—"}`;
    }
  }
}

function OutcomeLine({ outcome }: { outcome: ScenarioOutcome | undefined }) {
  if (!outcome) return null;
  if (outcome.warning) return <span className="block text-[10px] text-warning">{outcome.warning}</span>;
  if (outcome.payoff) {
    const { payoffDate, monthsSooner, interestSaved } = outcome.payoff;
    return (
      <span className="block text-[10px] text-positive">
        Termina {payoffDate ? formatDate(payoffDate, "MMM yyyy") : "—"}
        {monthsSooner > 0 ? `, ${monthsSooner} ${monthsSooner === 1 ? "mes" : "meses"} antes` : ""}
        {interestSaved > 0 ? `; ahorras ${formatMoney(interestSaved)} de intereses` : " (sin intereses que ahorrar)"}
      </span>
    );
  }
  if (outcome.newInstallment) {
    return (
      <span className="block text-[10px] text-muted-foreground">
        Primera cuota {formatMoney(outcome.newInstallment)}
      </span>
    );
  }
  return null;
}

export function ScenarioEditor({
  scenarios,
  outcomes,
  debts,
  cards,
  receivables,
  monthlyIncome,
  currentMonth,
  pending,
  draft,
  onChange,
}: {
  scenarios: ProjectionScenario[];
  outcomes: Map<string, ScenarioOutcome>;
  debts: ScenarioDebt[];
  cards: ScenarioCard[];
  receivables: ScenarioReceivable[];
  monthlyIncome: number;
  currentMonth: string;
  pending: boolean;
  draft: ScenarioDraft | null;
  onChange: (next: ScenarioChange) => void;
}) {
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Escenario de la lista que se está renombrando o recoloreando.
  const [editing, setEditing] = useState<{ id: string; title: string; color: string } | null>(null);
  const freshColor = nextScenarioColor(scenarios);
  const refs = { debts, cards, receivables };
  const payableDebts = debts.filter((debt) => debt.currentBalance > 0 && debt.fraction > 0);

  useEffect(() => {
    if (draft) {
      setForm(emptyForm(draft.type, currentMonth, nextScenarioColor(scenarios), draft.receivable));
      setError(null);
    }
    // Solo cuando llega un pedido nuevo, no cuando cambian los escenarios.
  }, [draft, currentMonth]);

  const set = (key: string, value: string) => setForm((current) => (current ? { ...current, [key]: value } : current));

  function add() {
    if (!form) return;
    const parsed = scenarioSchema.safeParse(toScenario(form));
    if (!parsed.success) {
      setError("Revisa los campos: falta un dato o hay un valor fuera de rango.");
      return;
    }
    if (scenarioMonths(parsed.data).some((month) => month < currentMonth)) {
      setError("El escenario no puede empezar en un mes que ya pasó.");
      return;
    }
    if (
      parsed.data.type === "extra_payment" &&
      scenarios.some((item) => item.type === "extra_payment" && item.debtId === (parsed.data as { debtId: number }).debtId)
    ) {
      setError("Esa deuda ya tiene un abono extra: bórralo o cámbialo.");
      return;
    }
    setError(null);
    setForm(null);
    onChange({ kind: "add", scenario: parsed.data });
  }

  const monthField = (key: string, label: string) => (
    <Field label={label}>
      <Input type="month" min={currentMonth} value={form?.[key] ?? ""} onChange={(event) => set(key, event.target.value)} />
    </Field>
  );
  const amountField = (label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input inputMode="decimal" value={form?.amount ?? ""} onChange={(event) => set("amount", event.target.value)} placeholder="0" />
    </Field>
  );

  function fields(type: ScenarioType) {
    switch (type) {
      case "salary":
        return (
          <>
            {amountField(
              "Nuevo ingreso mensual",
              monthlyIncome > 0 ? `Hoy ${formatMoney(monthlyIncome)} (Ajustes). La prima no cambia.` : "Falta tu ingreso mensual en Ajustes.",
            )}
            {monthField("month", "Desde")}
          </>
        );
      case "oneoff":
        return (
          <>
            <Field label="Nombre">
              <Input value={form?.name ?? ""} onChange={(event) => set("name", event.target.value)} placeholder="Arreglo de la moto" />
            </Field>
            {amountField("Monto")}
            {monthField("month", "Mes")}
            <Field label="Entra o sale">
              <Select value={form?.direction} onChange={(event) => set("direction", event.target.value)}>
                <option value="out">Sale</option>
                <option value="in">Entra</option>
              </Select>
            </Field>
          </>
        );
      case "loan":
        return (
          <>
            {amountField("Monto")}
            <Field label="Tasa EA %">
              <Input inputMode="decimal" value={form?.rateEa ?? ""} onChange={(event) => set("rateEa", event.target.value)} />
            </Field>
            <Field label="Plazo (meses)">
              <Input type="number" min={1} value={form?.termMonths ?? ""} onChange={(event) => set("termMonths", event.target.value)} />
            </Field>
            {monthField("month", "Mes del desembolso")}
            <Field label="Día de pago">
              <Input type="number" min={1} max={31} value={form?.paymentDay ?? ""} onChange={(event) => set("paymentDay", event.target.value)} />
            </Field>
          </>
        );
      case "card_purchase":
        return (
          <>
            {amountField("Monto")}
            <Field label="Tarjeta">
              <Select value={form?.cardId} onChange={(event) => set("cardId", event.target.value)}>
                <option value="">Elige una tarjeta</option>
                {cards.map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Cuotas">
              <Input type="number" min={1} max={60} value={form?.installments ?? ""} onChange={(event) => set("installments", event.target.value)} />
            </Field>
            {monthField("month", "Mes de la compra")}
            <Field label="Tasa EA %" hint={`Vacío: 0 % a 1 cuota y ${DEFAULT_DEBT_RATE_EA} % a más.`}>
              <Input inputMode="decimal" value={form?.rateEa ?? ""} onChange={(event) => set("rateEa", event.target.value)} />
            </Field>
          </>
        );
      case "extra_payment":
        return (
          <>
            <Field label="Deuda">
              <Select value={form?.debtId} onChange={(event) => set("debtId", event.target.value)}>
                <option value="">Elige una deuda</option>
                {payableDebts.map((debt) => (
                  <option key={debt.id} value={debt.id}>
                    {debt.name}
                  </option>
                ))}
              </Select>
            </Field>
            {amountField("Abono extra al mes", "Desde la próxima cuota pendiente.")}
          </>
        );
      case "lend":
        return (
          <>
            {amountField("Monto")}
            {monthField("month", "Mes en que presto")}
            {monthField("repayMonth", "Me devuelven desde")}
            <Field label="Cuotas de la devolución">
              <Input type="number" min={1} max={60} value={form?.installments ?? ""} onChange={(event) => set("installments", event.target.value)} />
            </Field>
          </>
        );
      case "receivable":
        return (
          <>
            <Field label="Qué cobro">
              <Select value={form?.receivable} onChange={(event) => set("receivable", event.target.value)}>
                <option value="all">Todas las que tienen fecha (cada una en su fecha)</option>
                {receivables.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.memberName}: {formatMoney(item.amount)}
                    {item.description ? ` (${item.description})` : ""}
                  </option>
                ))}
                <option value="amount">Otro monto</option>
              </Select>
            </Field>
            {form?.receivable === "amount" ? amountField("Monto") : null}
            {form?.receivable !== "all" ? monthField("month", "Mes en que llega") : null}
          </>
        );
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Escenarios (¿y si…?)</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Cambios encima de la base. Los activos se suman y el gráfico los compara con la base.
          </p>
        </div>
        {!form ? (
          <Button size="sm" variant="outline" onClick={() => setForm(emptyForm("oneoff", currentMonth, freshColor))}>
            <Plus className="h-3.5 w-3.5" />
            Agregar escenario
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {scenarios.length === 0 && !form ? (
          <p className="text-xs text-muted-foreground">
            Todavía no hay escenarios. Prueba un crédito, un abono extra o un cambio de sueldo.
          </p>
        ) : null}

        {scenarios.map((scenario, index) => {
          const color = scenarioColor(scenario, index);
          const isEditing = editing?.id === scenario.id;
          return (
            <div key={scenario.id} className="border-b border-border/60 py-2 last:border-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-1 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 accent-[var(--primary)]"
                    checked={scenario.active}
                    disabled={pending}
                    onChange={() => onChange({ kind: "toggle", id: scenario.id })}
                    aria-label={`Activar ${scenarioTitle(scenario)}`}
                  />
                  <span
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: color, opacity: scenario.active ? 1 : 0.4 }}
                  />
                  <span className={scenario.active ? "" : "text-muted-foreground"}>
                    <span className="block font-medium">{scenarioTitle(scenario)}</span>
                    <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
                      {TYPE_LABELS[scenario.type]}
                    </span>
                    <span className="block text-xs">{describeScenario(scenario, refs)}</span>
                    {scenario.active ? <OutcomeLine outcome={outcomes.get(scenario.id)} /> : null}
                  </span>
                </div>
                <span className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground"
                    disabled={pending}
                    onClick={() =>
                      setEditing(isEditing ? null : { id: scenario.id, title: scenario.title ?? "", color })
                    }
                    aria-label="Cambiar nombre o color"
                    title="Cambiar nombre o color"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-negative"
                    disabled={pending}
                    onClick={() => onChange({ kind: "remove", id: scenario.id })}
                    aria-label="Borrar escenario"
                    title="Borrar"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
              {isEditing && editing ? (
                <form
                  className="mt-2 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-background/40 p-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    onChange({
                      kind: "update",
                      id: scenario.id,
                      patch: { title: editing.title.trim() || undefined, color: editing.color },
                    });
                    setEditing(null);
                  }}
                >
                  <Field label="Nombre" className="min-w-48 flex-1">
                    <Input
                      autoFocus
                      value={editing.title}
                      maxLength={40}
                      placeholder={scenario.type === "oneoff" ? scenario.name : TYPE_LABELS[scenario.type]}
                      onChange={(event) => setEditing({ ...editing, title: event.target.value })}
                    />
                  </Field>
                  <Field label="Color (se aplica al tocarlo)" className="w-full">
                    <ColorSwatches
                      value={editing.color}
                      name={editing.title.trim() || scenarioTitle({ ...scenario, title: undefined })}
                      onPick={(picked) => {
                        // El color se aplica de una vez: el gráfico cambia al instante.
                        setEditing({ ...editing, color: picked });
                        onChange({ kind: "update", id: scenario.id, patch: { title: scenario.title, color: picked } });
                      }}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cerrar
                    </Button>
                    <Button size="sm" type="submit" disabled={pending}>
                      <Check className="h-3.5 w-3.5" />
                      Guardar nombre
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          );
        })}

        {form ? (
          <div className="mt-3 rounded-lg border border-border bg-background/40 p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Tipo">
                <Select
                  value={form.type}
                  onChange={(event) =>
                    setForm({ ...emptyForm(event.target.value as ScenarioType, currentMonth, form.color), title: form.title })
                  }
                >
                  {(Object.keys(TYPE_LABELS) as ScenarioType[]).map((type) => (
                    <option key={type} value={type}>
                      {TYPE_LABELS[type]}
                    </option>
                  ))}
                </Select>
              </Field>
              {form.type !== "oneoff" ? (
                <Field label="Nombre del escenario" hint="Así sale en la lista y en la leyenda del gráfico.">
                  <Input
                    value={form.title}
                    maxLength={40}
                    placeholder={TYPE_LABELS[form.type as ScenarioType]}
                    onChange={(event) => set("title", event.target.value)}
                  />
                </Field>
              ) : null}
              {fields(form.type as ScenarioType)}
            </div>
            <Field label="Color en el gráfico" className="mt-3">
              <ColorSwatches
                value={form.color}
                name={
                  form.title.trim() ||
                  (form.type === "oneoff" && form.name.trim()) ||
                  TYPE_LABELS[form.type as ScenarioType]
                }
                onPick={(color) => set("color", color)}
              />
            </Field>
            {error ? <p className="mt-2 text-xs text-negative">{error}</p> : null}
            <div className="mt-3 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setForm(null)}>
                Cancelar
              </Button>
              <Button size="sm" disabled={pending} onClick={add}>
                Agregar
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export type ScenarioChange =
  | { kind: "add"; scenario: ProjectionScenario }
  | { kind: "update"; id: string; patch: Pick<ProjectionScenario, "title" | "color"> }
  | { kind: "toggle"; id: string }
  | { kind: "remove"; id: string };
