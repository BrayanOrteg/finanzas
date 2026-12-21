"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { Account, Category, FamilyMember, WishlistItem, WishlistMethod } from "@/lib/types";
import type { PlanningContext } from "@/lib/queries";
import {
  deleteWishlistItem,
  purchaseWishlistItem,
  saveWishlistItem,
  setWishlistStatus,
} from "@/lib/actions/wishlist";
import {
  evaluateWishlistItem,
  evaluateWishlistPlan,
  type WishlistEvaluation,
  type WishlistReason,
} from "@/lib/finance/wishlist";
import { formatDate } from "@/lib/finance/dates";
import { DebtDialog } from "@/components/debts/debt-dialog";
import {
  centsToInput,
  formatMoney,
  parseAmountToCents,
} from "@/lib/finance/money";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";

const PRIORITY_LABEL: Record<string, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
};

const PRIORITY_TONE: Record<string, "muted" | "info" | "warning"> = {
  low: "muted",
  medium: "info",
  high: "warning",
};

function verdictTone(verdict: WishlistEvaluation["verdict"]) {
  return verdict === "recommended"
    ? "positive"
    : verdict === "tight"
      ? "warning"
      : "negative";
}

function verdictBar(verdict: WishlistEvaluation["verdict"]) {
  return verdict === "recommended"
    ? "bg-positive"
    : verdict === "tight"
      ? "bg-warning"
      : "bg-negative";
}

function ReasonIcon({ tone }: { tone: WishlistReason["tone"] }) {
  if (tone === "positive") return <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-positive" />;
  if (tone === "warning") return <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />;
  if (tone === "negative") return <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-negative" />;
  return <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" />;
}

function ProjectionRow({
  label,
  value,
  sign,
  tone,
  events,
}: {
  label: string;
  value: number;
  sign?: string;
  tone?: string;
  events?: Array<{ date?: string; label: string; amount: number }>;
}) {
  const [open, setOpen] = useState(false);
  const canExpand = Boolean(events && events.length > 0);

  return (
    <div>
      <button
        type="button"
        disabled={!canExpand}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex w-full items-center justify-between gap-2 text-left",
          canExpand ? "cursor-pointer hover:text-foreground" : "cursor-default",
        )}
      >
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
          {canExpand ? (
            <ChevronRight
              className={cn(
                "h-3 w-3 shrink-0 transition-transform",
                open ? "rotate-90" : "",
              )}
            />
          ) : (
            <span className="w-3 shrink-0" />
          )}
          <span className="truncate">
            {sign ? `${sign} ` : ""}
            {label}
          </span>
        </span>
        <span className={cn("tabular shrink-0", tone)}>{formatMoney(value)}</span>
      </button>

      {open && events ? (
        <div className="mt-1 max-h-44 overflow-y-auto rounded border border-border bg-card/60 p-2">
          {events.length === 0 ? (
            <p className="text-[10px] text-muted-foreground">Sin movimientos.</p>
          ) : (
            events.map((event, index) => (
              <div
                key={`${event.date}-${index}`}
                className="flex items-center justify-between gap-2 py-0.5 text-[10px]"
              >
                <span className="min-w-0 truncate text-muted-foreground">
                  {event.date ? (
                    <>
                      <span className="capitalize">{formatDate(event.date, "d MMM")}</span> ·{" "}
                    </>
                  ) : null}
                  {event.label}
                </span>
                <span className="tabular shrink-0">{formatMoney(event.amount)}</span>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

function ProjectionBlock({
  projection,
  finalProjection,
  liquid,
  accounts = [],
  method,
  outflowLabel,
}: {
  projection: WishlistEvaluation["projection"];
  finalProjection: WishlistEvaluation["projection"];
  liquid: number;
  accounts?: Account[];
  method?: WishlistMethod;
  outflowLabel?: string;
}) {
  if (!projection) return null;

  const outflowText =
    outflowLabel ?? (method === "credit_card" ? "Cuota de esta compra" : "Esta compra");

  return (
    <div className="mt-2 rounded-lg border border-border bg-background/40 p-2.5 text-[11px]">
      <p className="flex items-center gap-1.5 font-medium text-foreground">
        <TrendingUp className="h-3.5 w-3.5 text-info" />
        Con cuánta plata quedarías al {formatDate(projection.date, "d MMM yyyy")}
      </p>
      <div className="mt-2 flex flex-col gap-1">
        <ProjectionRow
          label="Líquido hoy"
          value={liquid}
          events={accounts.map((account) => ({
            label: account.name,
            amount: account.balance,
          }))}
        />
        <ProjectionRow
          label="Ingresos hasta esa fecha"
          value={projection.income}
          sign="+"
          tone="text-positive"
          events={projection.incomeEvents}
        />
        <ProjectionRow
          label="Otras obligaciones"
          value={projection.obligations}
          sign="−"
          tone="text-negative"
          events={projection.obligationEvents}
        />
        <ProjectionRow
          label={outflowText}
          value={projection.outflow}
          sign="−"
          tone="text-negative"
          events={projection.outflowEvents}
        />
        <div className="mt-1 flex items-center justify-between border-t border-border pt-1.5">
          <span className="font-medium">Saldo estimado</span>
          <span
            className={cn(
              "tabular font-semibold",
              projection.balance < 0 ? "text-negative" : "text-foreground",
            )}
          >
            {formatMoney(projection.balance)}
          </span>
        </div>
      </div>
      {finalProjection ? (
        <div className="mt-2 border-t border-border pt-2">
          <p className="text-[11px] font-medium text-foreground">
            Al último pago ({formatDate(finalProjection.date, "d MMM yyyy")}):{" "}
            <span
              className={finalProjection.balance < 0 ? "text-negative" : "text-foreground"}
            >
              {formatMoney(finalProjection.balance)}
            </span>
          </p>
          <div className="mt-1 flex flex-col gap-1">
            <ProjectionRow
              label="Ingresos hasta esa fecha"
              value={finalProjection.income}
              sign="+"
              tone="text-positive"
              events={finalProjection.incomeEvents}
            />
            <ProjectionRow
              label="Otras obligaciones"
              value={finalProjection.obligations}
              sign="−"
              tone="text-negative"
              events={finalProjection.obligationEvents}
            />
            <ProjectionRow
              label={outflowText}
              value={finalProjection.outflow}
              sign="−"
              tone="text-negative"
              events={finalProjection.outflowEvents}
            />
          </div>
        </div>
      ) : null}
      <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
        Toca una línea para ver qué la compone. Suma tu sueldo y los pagos recurrentes hasta esa
        fecha. De las cuotas de deuda solo cuenta tu parte: las asignadas a otras personas no
        salen de tu bolsillo.
      </p>
    </div>
  );
}

function ReasonList({ reasons }: { reasons: WishlistReason[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {reasons.map((reason, index) => (
        <li key={index} className="flex gap-2 text-[11px] leading-relaxed text-muted-foreground">
          <ReasonIcon tone={reason.tone} />
          <span>{reason.text}</span>
        </li>
      ))}
    </ul>
  );
}

function VerdictBadge({ evaluation }: { evaluation: WishlistEvaluation }) {
  return (
    <Badge tone={verdictTone(evaluation.verdict)}>
      {evaluation.verdictLabel} · {evaluation.score}/100
    </Badge>
  );
}

function ScoreBar({ evaluation }: { evaluation: WishlistEvaluation }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={cn("h-full rounded-full transition-all", verdictBar(evaluation.verdict))}
        style={{ width: `${Math.max(4, evaluation.score)}%` }}
      />
    </div>
  );
}

function MoneyStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "positive" | "negative" | "warning";
}) {
  return (
    <div className="rounded-xl border border-border bg-background/40 p-2.5">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-sm font-semibold",
          tone === "positive" ? "text-positive" : tone === "negative" ? "text-negative" : tone === "warning" ? "text-warning" : "",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function cardInfoFor(item: WishlistItem, accounts: Account[]) {
  if (item.payment_method !== "credit_card") return null;
  const card = accounts.find((account) => account.id === item.account_id);
  if (!card) return null;
  return {
    statementDay: card.statement_day,
    paymentDay: card.payment_day,
    creditLimit: card.credit_limit,
    balance: card.balance,
  };
}

function itemToInput(item: WishlistItem, accounts: Account[]) {
  return {
    amount: item.amount,
    targetDate: item.target_date,
    method: item.payment_method,
    installments: item.installments,
    card: cardInfoFor(item, accounts),
  };
}

export function PlanView({
  context,
  items,
  accounts,
  categories,
  members = [],
}: {
  context: PlanningContext;
  items: WishlistItem[];
  accounts: Account[];
  categories: Category[];
  members?: FamilyMember[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const cards = useMemo(
    () => accounts.filter((account) => account.type === "credit_card" && !account.archived),
    [accounts],
  );
  const liquidAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          !account.archived && ["cash", "bank", "savings"].includes(account.type),
      ),
    [accounts],
  );

  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [targetDate, setTargetDate] = useState(context.today);
  const [method, setMethod] = useState<WishlistMethod>("cash");
  const [accountId, setAccountId] = useState<number | "">(
    liquidAccounts[0]?.id ?? cards[0]?.id ?? "",
  );
  const [installments, setInstallments] = useState("1");
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium");
  const [categoryId, setCategoryId] = useState<number | "">("");
  const [notes, setNotes] = useState("");

  const cents = Math.max(0, parseAmountToCents(amount) ?? 0);
  const installmentCount = Math.max(1, Math.min(60, Number(installments) || 1));
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const cardInfo =
    method === "credit_card" && selectedAccount?.type === "credit_card"
      ? {
          statementDay: selectedAccount.statement_day,
          paymentDay: selectedAccount.payment_day,
          creditLimit: selectedAccount.credit_limit,
          balance: selectedAccount.balance,
        }
      : null;

  const evaluation = useMemo(
    () =>
      evaluateWishlistItem(context, {
        amount: cents,
        targetDate: targetDate || null,
        method,
        installments: installmentCount,
        card: cardInfo,
      }),
    [context, cents, targetDate, method, installmentCount, cardInfo],
  );

  const plannedItems = useMemo(
    () => items.filter((item) => item.status === "planned"),
    [items],
  );
  const historyItems = useMemo(
    () => items.filter((item) => item.status !== "planned"),
    [items],
  );

  const itemEvaluations = useMemo(() => {
    const map = new Map<number, WishlistEvaluation>();
    for (const item of plannedItems) {
      map.set(item.id, evaluateWishlistItem(context, itemToInput(item, accounts)));
    }
    return map;
  }, [plannedItems, context, accounts]);

  const planEvaluation = useMemo(
    () =>
      evaluateWishlistPlan(
        context,
        plannedItems.map((item) => ({
          id: item.id,
          name: item.name,
          amount: item.amount,
          targetDate: item.target_date,
          method: item.payment_method,
          installments: item.installments,
          card: cardInfoFor(item, accounts),
        })),
      ),
    [plannedItems, context, accounts],
  );

  function changeMethod(next: WishlistMethod) {
    setMethod(next);
    if (next === "credit_card") {
      if (!cards.some((card) => card.id === accountId)) {
        setAccountId(cards[0]?.id ?? "");
      }
    } else if (!liquidAccounts.some((account) => account.id === accountId)) {
      setAccountId(liquidAccounts[0]?.id ?? "");
    }
  }

  function resetForm() {
    setEditingId(null);
    setName("");
    setAmount("");
    setTargetDate(context.today);
    setMethod("cash");
    setAccountId(liquidAccounts[0]?.id ?? cards[0]?.id ?? "");
    setInstallments("1");
    setPriority("medium");
    setCategoryId("");
    setNotes("");
  }

  function editItem(item: WishlistItem) {
    setEditingId(item.id);
    setName(item.name);
    setAmount(centsToInput(item.amount));
    setTargetDate(item.target_date ?? context.today);
    setMethod(item.payment_method);
    setAccountId(item.account_id ?? "");
    setInstallments(String(item.installments));
    setPriority(item.priority);
    setCategoryId(item.category_id ?? "");
    setNotes(item.notes ?? "");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function submit() {
    if (!name.trim()) {
      toast.error("Ponle un nombre a la compra");
      return;
    }
    if (cents <= 0) {
      toast.error("Escribe un monto mayor a cero");
      return;
    }
    if (method === "credit_card" && !accountId) {
      toast.error("Selecciona la tarjeta de crédito");
      return;
    }

    startTransition(async () => {
      const result = await saveWishlistItem({
        id: editingId ?? undefined,
        name: name.trim(),
        amount: cents,
        targetDate: targetDate || null,
        categoryId: categoryId ? Number(categoryId) : null,
        accountId: accountId ? Number(accountId) : null,
        paymentMethod: method,
        installments: installmentCount,
        priority,
        notes: notes.trim() || null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(editingId ? "Compra actualizada" : "Compra agregada al plan");
      resetForm();
      router.refresh();
    });
  }

  function buy(item: WishlistItem) {
    startTransition(async () => {
      const result = await purchaseWishlistItem(item.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Compra registrada como movimiento");
      router.refresh();
    });
  }

  function changeStatus(item: WishlistItem, status: "planned" | "discarded") {
    // Restaurar una compra ya registrada borra el movimiento que creó y su
    // deuda: hay que avisarlo, porque toca el saldo de la cuenta.
    if (status === "planned" && item.status === "purchased") {
      const where = item.account_name ? `en ${item.account_name}` : "";
      if (
        !window.confirm(
          `¿Volver “${item.name}” a planeada? Se borrarán el gasto de ${formatMoney(
            item.amount,
          )} ${where} y la deuda con sus cuotas, porque los creó la app al registrar la compra.`,
        )
      ) {
        return;
      }
    }
    startTransition(async () => {
      const result = await setWishlistStatus(item.id, status);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        status === "planned"
          ? item.status === "purchased"
            ? "Compra restaurada: se deshizo el gasto y la deuda que había creado"
            : "Compra restaurada"
          : "Compra descartada",
      );
      router.refresh();
    });
  }

  function remove(item: WishlistItem) {
    if (typeof window !== "undefined" && !window.confirm(`¿Eliminar “${item.name}”?`)) {
      return;
    }
    startTransition(async () => {
      const result = await deleteWishlistItem(item.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Compra eliminada");
      if (editingId === item.id) resetForm();
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MoneyStat
          label="Liquidez total"
          value={formatMoney(context.liquid)}
          hint={`${liquidAccounts.length} cuenta${liquidAccounts.length === 1 ? "" : "s"} líquida${liquidAccounts.length === 1 ? "" : "s"}`}
        />
        <MoneyStat
          label="Disponible hasta el próximo pago"
          value={formatMoney(context.availableNow)}
          hint={
            context.pendingUntilSalary > 0
              ? `Aparta ${formatMoney(context.pendingUntilSalary)} para obligaciones`
              : "Sin obligaciones pendientes antes del pago"
          }
          tone={context.availableNow < 0 ? "negative" : undefined}
        />
        <MoneyStat
          label="Libre este mes"
          value={formatMoney(context.freeThisMonth)}
          hint="Ingreso neto − gastos promedio − cuotas de deuda"
          tone={context.freeThisMonth < 0 ? "negative" : "positive"}
        />
        <MoneyStat
          label="Próximo pago"
          value={
            context.nextSalaryDate
              ? formatDate(context.nextSalaryDate)
              : context.salaryPaused
                ? "En pausa"
                : "Sin configurar"
          }
          hint={
            context.nextSalaryDate
              ? context.daysToSalary === 0
                ? "Es hoy"
                : `En ${context.daysToSalary} día${context.daysToSalary === 1 ? "" : "s"}`
              : context.salaryPaused
                ? "Reactiva tu sueldo en Recurrentes"
                : "Configura el ingreso y el día de nómina en Ajustes"
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex-row items-start justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  {editingId ? "Editar compra" : "Simular compra"}
                </CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Mira el impacto antes de comprometer tu plata.
                </p>
              </div>
              {editingId ? (
                <Button variant="ghost" size="sm" onClick={resetForm}>
                  <X className="h-3.5 w-3.5" />
                  Cancelar
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Field label="¿Qué quieres comprar?">
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ej. Portátil, viaje, celular…"
                  maxLength={100}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Monto">
                  <Input
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    inputMode="decimal"
                    placeholder="0"
                  />
                </Field>
                <Field label="Fecha de compra">
                  <Input
                    type="date"
                    value={targetDate}
                    onChange={(event) => setTargetDate(event.target.value)}
                  />
                </Field>
              </div>

              <Field label="Forma de pago">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => changeMethod("cash")}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors",
                      method === "cash"
                        ? "border-primary/40 bg-primary/10 text-foreground"
                        : "border-border bg-background/40 text-muted-foreground hover:border-border-strong",
                    )}
                  >
                    <Banknote className="h-4 w-4" />
                    Efectivo / débito
                  </button>
                  <button
                    type="button"
                    onClick={() => changeMethod("credit_card")}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors",
                      method === "credit_card"
                        ? "border-primary/40 bg-primary/10 text-foreground"
                        : "border-border bg-background/40 text-muted-foreground hover:border-border-strong",
                    )}
                  >
                    <CreditCard className="h-4 w-4" />
                    Tarjeta de crédito
                  </button>
                </div>
              </Field>

              {method === "credit_card" ? (
                cards.length === 0 ? (
                  <div className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-[11px] text-muted-foreground">
                    No tienes tarjetas de crédito. Créala en{" "}
                    <Link href="/ajustes" className="font-medium text-primary">
                      Ajustes → Cuentas
                    </Link>{" "}
                    con su fecha de corte y pago.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Tarjeta">
                      <Select
                        value={accountId}
                        onChange={(event) =>
                          setAccountId(event.target.value ? Number(event.target.value) : "")
                        }
                      >
                        {cards.map((card) => (
                          <option key={card.id} value={card.id}>
                            {card.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Número de cuotas" hint="1 cuota = sin intereses.">
                      <Input
                        type="number"
                        min={1}
                        max={60}
                        value={installments}
                        onChange={(event) => setInstallments(event.target.value)}
                      />
                    </Field>
                  </div>
                )
              ) : (
                <Field label="Cuenta de pago" hint="De dónde saldría la plata.">
                  <Select
                    value={accountId}
                    onChange={(event) =>
                      setAccountId(event.target.value ? Number(event.target.value) : "")
                    }
                  >
                    <option value="">Sin cuenta</option>
                    {liquidAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} · {formatMoney(account.balance)}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field label="Prioridad">
                  <Select
                    value={priority}
                    onChange={(event) =>
                      setPriority(event.target.value as "low" | "medium" | "high")
                    }
                  >
                    <option value="low">Baja</option>
                    <option value="medium">Media</option>
                    <option value="high">Alta</option>
                  </Select>
                </Field>
                <Field label="Categoría">
                  <Select
                    value={categoryId}
                    onChange={(event) =>
                      setCategoryId(event.target.value ? Number(event.target.value) : "")
                    }
                  >
                    <option value="">Sin categoría</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <Field label="Notas">
                <Textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Detalles, enlace, modelo…"
                  className="min-h-16"
                />
              </Field>

              <div className="rounded-xl border border-border bg-background/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium">Evaluación</p>
                  <VerdictBadge evaluation={evaluation} />
                </div>
                <div className="mt-2">
                  <ScoreBar evaluation={evaluation} />
                </div>
                {evaluation.summary ? (
                  <p className="mt-2.5 text-[11px] font-medium leading-relaxed text-foreground">
                    {evaluation.summary}
                  </p>
                ) : null}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <MoneyStat
                    label={method === "credit_card" ? "Apartar hoy" : "Sale hoy"}
                    value={formatMoney(method === "credit_card" ? evaluation.reserved : cents)}
                    hint={method === "credit_card" ? "No baja tu liquidez, pero la compromete" : "Reduce tu saldo líquido"}
                  />
                  <MoneyStat
                    label="Disponible después"
                    value={formatMoney(
                      method === "credit_card"
                        ? evaluation.availableAfterReserve
                        : evaluation.afterPurchase,
                    )}
                    hint="Incluye obligaciones hasta el próximo pago"
                    tone={
                      (method === "credit_card"
                        ? evaluation.availableAfterReserve
                        : evaluation.afterPurchase) < 0
                        ? "negative"
                        : undefined
                    }
                  />
                </div>

                {method === "credit_card" && evaluation.firstPaymentDate ? (
                  <div className="mt-2 rounded-lg border border-info/20 bg-info/5 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                    <p className="flex items-center gap-1.5 font-medium text-foreground">
                      <CalendarDays className="h-3.5 w-3.5 text-info" />
                      Ciclo de la tarjeta
                    </p>
                    <p className="mt-1">
                      Compra el {formatDate(evaluation.purchaseDate)} → corte{" "}
                      {formatDate(evaluation.schedule[0]?.statementDate ?? "")} → pago{" "}
                      {formatDate(evaluation.firstPaymentDate)}.
                    </p>
                    {installmentCount > 1 ? (
                      <p>
                        {installmentCount} cuotas de {formatMoney(evaluation.monthlyPayment)}; la
                        última vence el {formatDate(evaluation.lastPaymentDate ?? "")}.
                      </p>
                    ) : (
                      <p>Una sola cuota, sin intereses si pagas antes del vencimiento.</p>
                    )}
                    {evaluation.creditAvailable !== null ? (
                      <p>
                        Cupo disponible: {formatMoney(evaluation.creditAvailable)}.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {evaluation.projection ? (
                  <ProjectionBlock
                    projection={evaluation.projection}
                    finalProjection={evaluation.finalProjection}
                    liquid={context.liquid}
                    accounts={liquidAccounts}
                    method={method}
                  />
                ) : null}

                <div className="mt-3">
                  <ReasonList reasons={evaluation.reasons} />
                </div>
              </div>

              <Button onClick={submit} disabled={pending} className="w-full">
                {pending ? (
                  "Guardando…"
                ) : editingId ? (
                  <>
                    <Save className="h-4 w-4" />
                    Guardar cambios
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    Agregar al plan
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-4 lg:col-span-3">
          <Card>
            <CardHeader className="flex-row items-start justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-primary" />
                  Plan de compras
                </CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  {plannedItems.length === 0
                    ? "Agrega compras para evaluar su impacto."
                    : `${plannedItems.length} compra${plannedItems.length === 1 ? "" : "s"} planeada${plannedItems.length === 1 ? "" : "s"} por ${formatMoney(context.plannedTotal)}.`}
                </p>
              </div>
              {plannedItems.length > 0 ? (
                <Badge tone={verdictTone(planEvaluation.verdict)}>
                  Plan:{" "}
                  {planEvaluation.verdict === "recommended"
                    ? "viable"
                    : planEvaluation.verdict === "tight"
                      ? "ajustado"
                      : "riesgoso"}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="rounded-xl border border-border bg-background/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium">Impacto de todo el plan</p>
                  <Badge tone={verdictTone(planEvaluation.verdict)}>
                    {planEvaluation.score}/100
                  </Badge>
                </div>
                <div className="mt-2">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full", verdictBar(planEvaluation.verdict))}
                      style={{ width: `${Math.max(4, planEvaluation.score)}%` }}
                    />
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <MoneyStat label="Total plan" value={formatMoney(planEvaluation.total)} />
                  <MoneyStat label="Efectivo/débito" value={formatMoney(planEvaluation.cashTotal)} />
                  <MoneyStat label="Tarjeta" value={formatMoney(planEvaluation.cardTotal)} />
                  <MoneyStat
                    label="Apartar tarjetas"
                    value={formatMoney(planEvaluation.reservedTotal)}
                    tone={planEvaluation.reservedTotal > context.liquid ? "negative" : undefined}
                  />
                </div>
                {planEvaluation.projection ? (
                  <ProjectionBlock
                    projection={planEvaluation.projection}
                    finalProjection={planEvaluation.finalProjection}
                    liquid={context.liquid}
                    accounts={liquidAccounts}
                    outflowLabel="Pagos del plan"
                  />
                ) : null}

                <div className="mt-3">
                  <ReasonList reasons={planEvaluation.reasons} />
                </div>
                {planEvaluation.minBalanceDate ? (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Punto más bajo proyectado:{" "}
                    <span className={planEvaluation.minBalance < 0 ? "text-negative" : "text-foreground"}>
                      {formatMoney(planEvaluation.minBalance)}
                    </span>{" "}
                    alrededor del {formatDate(planEvaluation.minBalanceDate)}.
                  </p>
                ) : null}
              </div>

              {plannedItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                  Todavía no hay compras en el plan. Simula una a la izquierda y guárdala.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {plannedItems.map((item) => {
                    const itemEvaluation = itemEvaluations.get(item.id);
                    if (!itemEvaluation) return null;
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-border bg-background/40 p-3"
                      >
                        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-medium">{item.name}</p>
                              <Badge tone={PRIORITY_TONE[item.priority]}>
                                {PRIORITY_LABEL[item.priority]}
                              </Badge>
                              <Badge tone={item.payment_method === "credit_card" ? "info" : "muted"}>
                                {item.payment_method === "credit_card" ? (
                                  <>
                                    <CreditCard className="h-3 w-3" />
                                    {item.installments} cuota{item.installments === 1 ? "" : "s"}
                                  </>
                                ) : (
                                  <>
                                    <Banknote className="h-3 w-3" />
                                    Efectivo
                                  </>
                                )}
                              </Badge>
                            </div>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              {formatMoney(item.amount)} ·{" "}
                              {item.target_date ? formatDate(item.target_date) : "Sin fecha"}
                              {item.account_name ? ` · ${item.account_name}` : ""}
                            </p>
                          </div>
                          <VerdictBadge evaluation={itemEvaluation} />
                        </div>

                        <div className="mt-2">
                          <ScoreBar evaluation={itemEvaluation} />
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <MoneyStat
                            label={item.payment_method === "credit_card" ? "Apartar" : "Sale"}
                            value={formatMoney(
                              item.payment_method === "credit_card"
                                ? itemEvaluation.reserved
                                : item.amount,
                            )}
                          />
                          <MoneyStat
                            label="Disponible después"
                            value={formatMoney(
                              item.payment_method === "credit_card"
                                ? itemEvaluation.availableAfterReserve
                                : itemEvaluation.afterPurchase,
                            )}
                            tone={
                              (item.payment_method === "credit_card"
                                ? itemEvaluation.availableAfterReserve
                                : itemEvaluation.afterPurchase) < 0
                                ? "negative"
                                : undefined
                            }
                          />
                          <MoneyStat
                            label={item.payment_method === "credit_card" ? "Primer pago" : "Colchón"}
                            value={
                              item.payment_method === "credit_card"
                                ? itemEvaluation.firstPaymentDate
                                  ? formatDate(itemEvaluation.firstPaymentDate)
                                  : "—"
                                : `${itemEvaluation.emergencyAfterMonths.toFixed(1)} meses`
                            }
                            hint={
                              item.payment_method === "credit_card"
                                ? formatMoney(itemEvaluation.monthlyPayment)
                                : `Meta: ${context.emergencyMonths} meses`
                            }
                          />
                          <MoneyStat
                            label="Libre del mes"
                            value={`${itemEvaluation.impactPct.toFixed(0)}%`}
                            hint="Del excedente mensual"
                            tone={itemEvaluation.impactPct > 100 ? "warning" : undefined}
                          />
                        </div>

                        {itemEvaluation.projection ? (
                          <p className="mt-2 rounded border border-border bg-card/60 px-2.5 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
                            Al {formatDate(itemEvaluation.projection.date, "d MMM yyyy")} te
                            quedarían{" "}
                            <span
                              className={
                                itemEvaluation.projection.balance < 0
                                  ? "text-negative"
                                  : "text-foreground"
                              }
                            >
                              {formatMoney(itemEvaluation.projection.balance)}
                            </span>{" "}
                            después del sueldo, las obligaciones y esta compra.
                          </p>
                        ) : null}

                        {item.payment_method === "credit_card" && itemEvaluation.schedule.length > 0 ? (
                          <details className="mt-3 rounded-lg border border-border bg-card/60 p-2.5">
                            <summary className="cursor-pointer text-[11px] font-medium text-muted-foreground">
                              Ver calendario de cuotas
                            </summary>
                            <div className="mt-2 flex flex-col gap-1">
                              {itemEvaluation.schedule.map((row) => (
                                <div
                                  key={row.index}
                                  className="flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <span className="text-muted-foreground">
                                    Cuota {row.index} · corte {formatDate(row.statementDate, "d MMM")} · pago{" "}
                                    {formatDate(row.paymentDate, "d MMM")}
                                  </span>
                                  <span className="font-medium">{formatMoney(row.amount)}</span>
                                </div>
                              ))}
                            </div>
                          </details>
                        ) : null}

                        <div className="mt-2">
                          <ReasonList reasons={itemEvaluation.reasons.slice(0, 3)} />
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {item.payment_method === "credit_card" ? (
                            <DebtDialog
                              accounts={accounts}
                              members={members}
                              purchase={item}
                              trigger={
                                <Button size="sm" disabled={pending}>
                                  <Check className="h-3.5 w-3.5" />
                                  Ya la compré
                                </Button>
                              }
                            />
                          ) : (
                            <Button size="sm" onClick={() => buy(item)} disabled={pending}>
                              <Check className="h-3.5 w-3.5" />
                              Ya la compré
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => editItem(item)}
                            disabled={pending}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => changeStatus(item, "discarded")}
                            disabled={pending}
                          >
                            <X className="h-3.5 w-3.5" />
                            Descartar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => remove(item)}
                            disabled={pending}
                            className="text-negative hover:text-negative"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Eliminar
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {historyItems.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Historial</CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Compras registradas o descartadas.
                </p>
              </CardHeader>
              <CardContent className="flex flex-col divide-y divide-border/60">
                {historyItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center gap-2 py-2.5 first:pt-0 last:pb-0 sm:gap-3"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                      {item.payment_method === "credit_card" ? (
                        <CreditCard className="h-3.5 w-3.5" />
                      ) : (
                        <Banknote className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate text-xs font-medium">{item.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {formatMoney(item.amount)} ·{" "}
                        {item.target_date ? formatDate(item.target_date) : "Sin fecha"}
                      </p>
                    </div>
                    <div className="flex w-full items-center gap-1 sm:w-auto sm:shrink-0">
                      <Badge tone={item.status === "purchased" ? "positive" : "muted"}>
                        {item.status === "purchased" ? "Comprada" : "Descartada"}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Restaurar"
                        onClick={() => changeStatus(item, "planned")}
                        disabled={pending}
                        className="ml-auto"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Eliminar"
                        onClick={() => remove(item)}
                        disabled={pending}
                        className="text-negative hover:text-negative"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
