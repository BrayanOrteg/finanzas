"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type {
  Account,
  Debt,
  DebtShare,
  DebtType,
  FamilyMember,
  WishlistItem,
} from "@/lib/types";
import { saveDebt } from "@/lib/actions/debts";
import { purchaseWishlistItem } from "@/lib/actions/wishlist";
import { setDebtShares } from "@/lib/actions/debt-shares";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import {
  buildSchedule,
  currentBalanceFromSchedule,
  firstPaymentDateOf,
  scheduleDate,
  standardPayment,
} from "@/lib/finance/amortization";
import { addMonthsISO, clampDayOfMonth, formatDate, todayISO } from "@/lib/finance/dates";
import {
  DEFAULT_DEBT_RATE_EA,
  nextStatementDate,
  paymentDateForStatement,
  purchaseRateEa,
  scheduleInputFor,
} from "@/lib/finance/card";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";

const DEBT_TYPES: Array<{ value: DebtType; label: string }> = [
  { value: "credit_card", label: "Tarjeta de crédito" },
  { value: "personal_loan", label: "Crédito personal" },
  { value: "mortgage", label: "Hipoteca" },
  { value: "vehicle", label: "Crédito de vehículo" },
  { value: "student", label: "Crédito educativo" },
  { value: "family", label: "Deuda familiar" },
  { value: "other", label: "Otro" },
];

type CardInfo = { statementDay: number | null; paymentDay: number | null };

/** Primera cuota por defecto: la misma regla que el cronograma guardado. */
function firstPaymentDateFor(
  start: string,
  card: CardInfo | null,
  paymentDay: number | null,
): string {
  const input = scheduleInputFor(
    {
      principal: 0,
      annual_rate_ea: 0,
      term_months: 1,
      monthly_payment: null,
      extra_payment: 0,
      start_date: start,
      payment_day: paymentDay ?? Number(start.slice(8, 10)),
      first_payment_date: null,
    },
    card,
  );
  return firstPaymentDateOf(input);
}

/** Cuotas vencidas hasta hoy, con las mismas fechas del cronograma. */
function paidCountFor(
  firstPayment: string,
  termMonths: number,
  paymentDay: number | null,
): number {
  if (!firstPayment || termMonths <= 0) return 0;
  let count = 0;
  for (let n = 1; n <= termMonths; n += 1) {
    if (scheduleDate(firstPayment, paymentDay, n) <= todayISO()) count += 1;
    else break;
  }
  return count;
}

/**
 * Deuda precargada desde una compra del plan: el formulario pide lo mismo que
 * una deuda nueva (tasa, plazo, primera cuota, cómo se cuenta y partes) con lo
 * que ya se sabe de la compra. Una sola cuota no genera intereses.
 */
function purchaseSeed(purchase: WishlistItem | undefined): Debt | null {
  if (!purchase) return null;
  const termMonths = Math.max(1, purchase.installments ?? 1);
  return {
    id: 0,
    name: purchase.name,
    type: "credit_card",
    lender: purchase.account_name ?? null,
    principal: purchase.amount,
    annual_rate_ea: purchaseRateEa(termMonths),
    term_months: termMonths,
    start_date: purchase.target_date ?? todayISO(),
    payment_day: null,
    first_payment_date: null,
    monthly_payment: null,
    extra_payment: 0,
    account_id: purchase.account_id,
    // La compra ya entró en el saldo de la tarjeta: la deuda vive dentro de él
    // y solo aporta el plan de cuotas, para no contar la misma plata dos veces.
    account_balance_mode: "account",
    notes: "Compra del plan de compras",
    active: 1,
    created_at: "",
  };
}

export function DebtDialog({
  accounts,
  members = [],
  initial,
  initialShares = [],
  trigger,
  purchase,
}: {
  accounts: Account[];
  members?: FamilyMember[];
  initial?: Debt | null;
  initialShares?: DebtShare[];
  trigger?: React.ReactNode;
  /** Compra del plan que se está registrando: prellena y vincula al guardar. */
  purchase?: WishlistItem;
}) {
  // Clave con primitivos: el objeto compra cambia de identidad en cada render.
  const purchaseKey = purchase
    ? `${purchase.id}:${purchase.amount}:${purchase.installments}:${purchase.account_id ?? ""}:${
        purchase.target_date ?? ""
      }`
    : "";
  const seed = useMemo(
    () => initial ?? purchaseSeed(purchase),
    [initial, purchaseKey],
  );
  const seedAccount = seed?.account_id
    ? accounts.find((account) => account.id === seed.account_id)
    : undefined;
  const seedCard: CardInfo | null =
    seedAccount?.type === "credit_card"
      ? {
          statementDay: seedAccount.statement_day,
          paymentDay: seedAccount.payment_day,
        }
      : null;

  const [open, setOpen] = useState(false);
  const [name, setName] = useState(seed?.name ?? "");
  const [type, setType] = useState<DebtType>(seed?.type ?? "personal_loan");
  const [lender, setLender] = useState(seed?.lender ?? "");
  const [principal, setPrincipal] = useState(seed ? centsToInput(seed.principal) : "");
  const [rate, setRate] = useState(String(seed?.annual_rate_ea ?? DEFAULT_DEBT_RATE_EA));
  const [term, setTerm] = useState(String(seed?.term_months ?? 48));
  const [startDate, setStartDate] = useState(seed?.start_date ?? todayISO());
  const [paymentDay, setPaymentDay] = useState(String(seed?.payment_day ?? ""));
  const seedFirstPayment = seed
    ? (seed.first_payment_date ??
        firstPaymentDateFor(seed.start_date, seedCard, seed.payment_day))
    : "";
  const [firstPayment, setFirstPayment] = useState(seedFirstPayment);
  const [paid, setPaid] = useState(() =>
    seed
      ? String(
          paidCountFor(seedFirstPayment, seed.term_months, seedCard?.paymentDay ?? seed.payment_day),
        )
      : "0",
  );
  const [payment, setPayment] = useState(
    seed?.monthly_payment ? centsToInput(seed.monthly_payment) : "",
  );
  const [extra, setExtra] = useState(seed ? centsToInput(seed.extra_payment) : "0");
  const [accountId, setAccountId] = useState<number | "">(seed?.account_id ?? "");
  const [balanceMode, setBalanceMode] = useState<"auto" | "account" | "separate">(
    seed?.account_balance_mode ?? "auto",
  );
  const [notes, setNotes] = useState(seed?.notes ?? "");
  const [shareUnit, setShareUnit] = useState<"pct" | "amount">(() =>
    initialShares.some((share) => share.share_amount != null) ? "amount" : "pct",
  );
  const [shareRows, setShareRows] = useState<Array<{ memberId: number | ""; value: string }>>(
    () =>
      initialShares.map((share) => ({
        memberId: share.member_id,
        value:
          share.share_amount != null
            ? centsToInput(share.share_amount)
            : String(share.share_pct ?? ""),
      })),
  );
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  // Firma estable: el array de partes cambia de identidad en cada render del
  // padre y, si se usa directo como dependencia, el efecto entra en bucle.
  const sharesSignature = (initialShares ?? [])
    .map(
      (share) =>
        `${share.member_id}:${share.share_pct ?? ""}:${share.share_amount ?? ""}`,
    )
    .join("|");

  useEffect(() => {
    if (!open) return;
    setName(seed?.name ?? "");
    setType(seed?.type ?? "personal_loan");
    setLender(seed?.lender ?? "");
    setPrincipal(seed ? centsToInput(seed.principal) : "");
    setRate(String(seed?.annual_rate_ea ?? DEFAULT_DEBT_RATE_EA));
    setTerm(String(seed?.term_months ?? 48));
    setStartDate(seed?.start_date ?? todayISO());
    setPaymentDay(String(seed?.payment_day ?? ""));
    const first = seed
      ? (seed.first_payment_date ??
          firstPaymentDateFor(seed.start_date, seedCard, seed.payment_day))
      : "";
    setFirstPayment(first);
    setPaid(
      seed
        ? String(paidCountFor(first, seed.term_months, seedCard?.paymentDay ?? seed.payment_day))
        : "0",
    );
    setPayment(seed?.monthly_payment ? centsToInput(seed.monthly_payment) : "");
    setExtra(seed ? centsToInput(seed.extra_payment) : "0");
    setAccountId(seed?.account_id ?? "");
    setBalanceMode(seed?.account_balance_mode ?? "auto");
    setNotes(seed?.notes ?? "");
    setShareUnit(
      initialShares.some((share) => share.share_amount != null) ? "amount" : "pct",
    );
    setShareRows(
      initialShares.map((share) => ({
        memberId: share.member_id,
        value:
          share.share_amount != null
            ? centsToInput(share.share_amount)
            : String(share.share_pct ?? ""),
      })),
    );
  }, [open, seed, sharesSignature]);

  const principalCents = parseAmountToCents(principal) ?? 0;
  const rateNumber = Number(rate) || 0;
  const termNumber = Number(term) || 0;
  const selectedAccount = accounts.find((account) => account.id === Number(accountId));
  const isDebtAccount = Boolean(
    selectedAccount && ["credit_card", "loan"].includes(selectedAccount.type),
  );
  const cardInfo: CardInfo | null =
    selectedAccount?.type === "credit_card"
      ? {
          statementDay: selectedAccount.statement_day,
          paymentDay: selectedAccount.payment_day,
        }
      : null;
  const hasCardCycle = Boolean(cardInfo?.statementDay && cardInfo?.paymentDay);
  // El día de las cuotas desde la segunda: el de la tarjeta, o el que escribas.
  const effectivePaymentDay = cardInfo?.paymentDay ?? (Number(paymentDay) || null);
  // Ciclo real: compra → corte → pago (ej. 31 oct, corte 14 → paga 4 dic).
  const cardCycle = hasCardCycle
    ? (() => {
        const statement = nextStatementDate(startDate, cardInfo!.statementDay!);
        return {
          statement,
          payment: paymentDateForStatement(statement, cardInfo!.paymentDay!),
        };
      })()
    : null;
  const suggested =
    principalCents > 0 && termNumber > 0
      ? standardPayment(principalCents, rateNumber, termNumber)
      : 0;

  const paidNumber = Math.max(0, Math.min(termNumber, Number(paid) || 0));
  const previewSchedule =
    principalCents > 0 && termNumber > 0
      ? buildSchedule({
          principal: principalCents,
          annualRateEa: rateNumber,
          termMonths: termNumber,
          monthlyPayment: payment.trim() ? parseAmountToCents(payment) : null,
          extraPayment: parseAmountToCents(extra) ?? 0,
          startDate,
          paymentDay: effectivePaymentDay,
          firstPaymentDate: firstPayment || null,
        })
      : null;
  const previewBalance = previewSchedule
    ? currentBalanceFromSchedule(previewSchedule, todayISO(), principalCents)
    : 0;
  // Base del reparto: la deuda completa (capital + intereses), igual que el
  // servidor. Las cuotas vencidas al asignar la parte se anotan como pagadas.
  const obligation =
    previewSchedule !== null
      ? previewSchedule.rows.reduce((sum, row) => sum + row.payment, 0)
      : suggested * termNumber;

  // Reparto entre otras personas (porcentaje o monto).
  const parsePct = (value: string) => {
    const numeric = Number(String(value).replace(",", "."));
    return Number.isFinite(numeric) ? numeric : 0;
  };
  const assignedAmount = shareRows.reduce((sum, row) => {
    if (shareUnit === "pct") {
      return sum + Math.round((parsePct(row.value) / 100) * obligation);
    }
    return sum + (parseAmountToCents(row.value) ?? 0);
  }, 0);
  const myShareAmount = Math.max(0, obligation - assignedAmount);
  const mySharePct =
    obligation > 0 ? Math.max(0, (myShareAmount / obligation) * 100) : 100;
  const shareOverflow = obligation > 0 ? assignedAmount > obligation + 1 : false;

  function addShareRow() {
    setShareRows((current) => [...current, { memberId: "", value: "" }]);
  }

  function removeShareRow(index: number) {
    setShareRows((current) => current.filter((_, i) => i !== index));
  }

  function changeShareUnit(unit: "pct" | "amount") {
    if (unit === shareUnit) return;
    setShareRows((current) =>
      current.map((row) => {
        if (unit === "amount") {
          const pct = parsePct(row.value);
          return {
            ...row,
            value: obligation > 0 ? centsToInput(Math.round((pct / 100) * obligation)) : "",
          };
        }
        const cents = parseAmountToCents(row.value) ?? 0;
        return {
          ...row,
          value:
            obligation > 0
              ? String(Math.round((cents / obligation) * 1000) / 10)
              : "",
        };
      }),
    );
    setShareUnit(unit);
  }

  /** Primer día `day` estrictamente posterior a `asOf`. */
  function nextPaymentDate(day: number, asOf: string): string {
    const candidate = clampDayOfMonth(asOf, day);
    return candidate > asOf ? candidate : clampDayOfMonth(addMonthsISO(asOf, 1), day);
  }

  function handleFirstPaymentChange(value: string) {
    setFirstPayment(value);
    setPaid(String(paidCountFor(value, termNumber, effectivePaymentDay)));
  }

  function handlePaidChange(value: string) {
    setPaid(value);
    const count = Math.max(0, Math.min(termNumber, Number(value) || 0));
    const day = hasCardCycle
      ? cardInfo!.paymentDay!
      : Number(paymentDay) || Number(todayISO().slice(8, 10));
    setFirstPayment(clampDayOfMonth(addMonthsISO(nextPaymentDate(day, todayISO()), -count), day));
  }

  function handleStartDateChange(value: string) {
    setStartDate(value);
    const first = firstPaymentDateFor(
      value,
      cardInfo,
      Number(paymentDay) || null,
    );
    setFirstPayment(first);
    setPaid(String(paidCountFor(first, termNumber, effectivePaymentDay)));
  }

  function handlePaymentDayChange(value: string) {
    setPaymentDay(value);
    const first = firstPaymentDateFor(
      startDate,
      cardInfo,
      Number(value) || null,
    );
    setFirstPayment(first);
    setPaid(String(paidCountFor(first, termNumber, cardInfo?.paymentDay ?? (Number(value) || null))));
  }

  function handleTermChange(value: string) {
    setTerm(value);
    const months = Number(value) || 0;
    setPaid(String(Math.max(0, Math.min(months, Number(paid) || 0))));
  }

  function submit() {
    if (!name.trim()) {
      toast.error("Escribe un nombre");
      return;
    }
    if (principalCents <= 0) {
      toast.error("Escribe el capital de la deuda");
      return;
    }
    if (termNumber <= 0) {
      toast.error("El plazo debe ser mayor a cero");
      return;
    }
    if (shareOverflow) {
      toast.error("Las partes de otras personas superan el total de la deuda");
      return;
    }

    // Si se quita a una persona con abonos, se borrarán esos abonos.
    const removedWithPayments = initialShares.filter(
      (share) =>
        (share.payments?.length ?? 0) > 0 &&
        !shareRows.some((row) => row.memberId === share.member_id),
    );
    if (removedWithPayments.length > 0) {
      const total = removedWithPayments.reduce((sum, share) => sum + (share.paid ?? 0), 0);
      const names = removedWithPayments
        .map((share) => share.member_name ?? "esta persona")
        .join(", ");
      if (
        !window.confirm(
          `Vas a quitar a ${names}. Se borrarán sus abonos por ${formatMoney(
            total,
          )} y los movimientos que creó la app (la cuenta volverá al saldo anterior). ¿Continuar?`,
        )
      ) {
        return;
      }
    }

    const paymentCents = payment.trim() ? parseAmountToCents(payment) : null;
    const extraCents = parseAmountToCents(extra) ?? 0;

    const debtInput = {
      id: initial?.id,
      name,
      type,
      lender: lender || null,
      principal: principalCents,
      annualRateEa: rateNumber,
      termMonths: termNumber,
      startDate,
      paymentDay: hasCardCycle
        ? cardInfo!.paymentDay
        : paymentDay
          ? Number(paymentDay)
          : null,
      firstPaymentDate: firstPayment || null,
      monthlyPayment: paymentCents && paymentCents > 0 ? paymentCents : null,
      extraPayment: extraCents > 0 ? extraCents : 0,
      accountId: accountId ? Number(accountId) : null,
      accountBalanceMode: balanceMode,
      notes: notes || null,
    };

    const shares = shareRows
      .filter((row) => row.memberId)
      .map((row) => {
        if (shareUnit === "pct") {
          return { memberId: Number(row.memberId), pct: parsePct(row.value) };
        }
        return {
          memberId: Number(row.memberId),
          amount: parseAmountToCents(row.value) ?? 0,
        };
      })
      .filter((row) => ("pct" in row ? (row.pct ?? 0) > 0 : (row.amount ?? 0) > 0));

    startTransition(async () => {
      // Compra del plan: deuda y movimiento se escriben juntos en el servidor,
      // porque son la misma plata partida en dos registros.
      let debtId: number | null = null;
      if (purchase) {
        const bought = await purchaseWishlistItem(purchase.id, debtInput);
        if (!bought.ok) {
          toast.error(bought.error);
          return;
        }
        debtId = bought.data?.debtId ?? null;
      } else {
        const saved = await saveDebt(debtInput);
        if (!saved.ok) {
          toast.error(saved.error);
          return;
        }
        debtId = saved.data ?? null;
      }

      // Una deuda que ya existía se guarda aunque quede sin partes: así se quita
      // a la última persona.
      if (debtId && (shares.length > 0 || initial?.id)) {
        const sharesResult = await setDebtShares(debtId, shares);
        if (!sharesResult.ok) {
          toast.error(sharesResult.error);
          router.refresh();
          return;
        }
      }

      toast.success(
        purchase
          ? "Compra registrada: movimiento en la tarjeta y deuda con sus cuotas"
          : initial
            ? "Deuda actualizada"
            : "Deuda registrada",
      );
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <Plus className="h-4 w-4" />
            Nueva deuda
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {purchase
              ? "Registrar compra con tarjeta"
              : initial
                ? "Editar deuda"
                : "Nueva deuda"}
          </DialogTitle>
          <DialogDescription>
            {purchase
              ? `Al guardar se registra el gasto de ${formatMoney(
                  purchase.amount,
                )} en ${purchase.account_name ?? "la tarjeta"} y esta deuda queda como su plan de cuotas. La plata cuenta una sola vez: manda el saldo de la tarjeta.`
              : "Con la tasa efectiva anual y el plazo calculamos la cuota, los intereses y la fecha en que quedarás libre."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nombre">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ej. Tarjeta Visa"
              maxLength={80}
            />
          </Field>
          <Field label="Tipo">
            <Select value={type} onChange={(event) => setType(event.target.value as DebtType)}>
              {DEBT_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Entidad / prestamista">
            <Input
              value={lender}
              onChange={(event) => setLender(event.target.value)}
              placeholder="Ej. Bancolombia"
              maxLength={80}
            />
          </Field>
          <Field
            label="Cuenta donde vive la deuda"
            hint="La tarjeta o crédito de tu app que ya tiene este saldo."
          >
            <Select
              value={accountId}
              onChange={(event) => setAccountId(Number(event.target.value))}
            >
              <option value="">Sin vincular</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {formatMoney(account.balance)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Capital financiado" hint="Monto original del crédito, no el saldo actual.">
            <Input
              value={principal}
              onChange={(event) => setPrincipal(event.target.value)}
              inputMode="decimal"
              placeholder="0"
            />
          </Field>
          <Field label="Tasa efectiva anual (EA %)">
            <Input
              type="number"
              step="0.01"
              min={0}
              value={rate}
              onChange={(event) => setRate(event.target.value)}
            />
          </Field>
          <Field label="Plazo en meses">
            <Input
              type="number"
              min={1}
              max={600}
              value={term}
              onChange={(event) => handleTermChange(event.target.value)}
            />
          </Field>
          <Field
            label="Cuotas ya pagadas"
            hint="Cuántas cuotas ya has pagado. Ajusta la primera cuota para que el saldo quede correcto."
          >
            <Input
              type="number"
              min={0}
              max={termNumber}
              value={paid}
              onChange={(event) => handlePaidChange(event.target.value)}
            />
          </Field>
          <Field
            label="Fecha de inicio"
            hint={
              hasCardCycle
                ? "Fecha de la compra o del consumo en la tarjeta."
                : "Fecha en que empezó la deuda."
            }
          >
            <Input
              type="date"
              value={startDate}
              onChange={(event) => handleStartDateChange(event.target.value)}
            />
          </Field>
          <Field
            label="Primera cuota"
            hint={
              hasCardCycle && cardCycle
                ? `El ciclo de la tarjeta sugiere ${formatDate(cardCycle.payment, "d MMM")}. Puedes cambiarla (por ejemplo, para empezar a pagar un mes después).`
                : "Fecha del primer pago de la deuda."
            }
          >
            <Input
              type="date"
              value={firstPayment}
              onChange={(event) => handleFirstPaymentChange(event.target.value)}
            />
          </Field>
          {hasCardCycle && cardCycle ? (
            <div className="rounded border border-info/40 bg-info/5 p-3 text-[11px] leading-relaxed sm:col-span-2">
              <p className="tv-label text-[9px] text-muted-foreground">
                Ciclo de la tarjeta
              </p>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  Compra{" "}
                  <strong className="text-foreground">{formatDate(startDate, "d MMM yyyy")}</strong>
                </span>
                <span className="text-muted-foreground">→</span>
                <span>
                  Corte{" "}
                  <strong className="text-foreground">
                    {formatDate(cardCycle.statement, "d MMM yyyy")}
                  </strong>
                </span>
              </div>
              <p className="mt-1.5 text-[10px] text-muted-foreground">
                El primer pago cae el día {cardInfo?.paymentDay} siguiente a ese corte (usa la
                primera cuota editable de arriba). Las siguientes cuotas caen el mismo día de
                cada mes.
              </p>
            </div>
          ) : (
            <Field
              label="Día de pago"
              hint="Día del mes en que pagas la cuota. Si lo dejas vacío, usamos el día de la fecha de inicio."
            >
              <Input
                type="number"
                min={1}
                max={31}
                value={paymentDay}
                onChange={(event) => handlePaymentDayChange(event.target.value)}
                placeholder="Ej. 15"
              />
            </Field>
          )}
          <Field
            label="Cuota mensual (opcional)"
            hint={
              suggested > 0
                ? `Cuota calculada: ${formatMoney(suggested)}. Déjala vacía para usar esta.`
                : undefined
            }
          >
            <Input
              value={payment}
              onChange={(event) => setPayment(event.target.value)}
              inputMode="decimal"
              placeholder={suggested > 0 ? formatMoney(suggested) : "Automática"}
            />
          </Field>
          <Field label="Abono extra mensual">
            <Input
              value={extra}
              onChange={(event) => setExtra(event.target.value)}
              inputMode="decimal"
              placeholder="0"
            />
          </Field>
        </div>

        {paidNumber > 0 && principalCents > 0 && termNumber > 0 ? (
          <p className="mt-3 rounded-xl border border-info/25 bg-info/5 p-3 text-[11px] leading-relaxed text-muted-foreground">
            Con <span className="font-medium text-foreground">{paidNumber}</span> de{" "}
            <span className="font-medium text-foreground">{termNumber}</span> cuotas pagadas, el
            saldo actual sería{" "}
            <span className="font-medium text-foreground">{formatMoney(previewBalance)}</span> y
            te quedarían{" "}
            <span className="font-medium text-foreground">
              {Math.max(0, termNumber - paidNumber)}
            </span>{" "}
            cuotas. Si tu banco te da otro saldo, escribe el saldo actual como capital y pon 0
            cuotas pagadas.
          </p>
        ) : null}

        {accountId ? (
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3">
            <Field
              label="Cómo se cuenta esta deuda"
              hint={
                isDebtAccount
                  ? "Para que la app no sume dos veces la misma plata."
                  : "Esta cuenta no tiene saldo de deuda, así que la deuda siempre suma."
              }
            >
              <Select
                value={balanceMode}
                onChange={(event) =>
                  setBalanceMode(event.target.value as "auto" | "account" | "separate")
                }
              >
                <option value="auto">Automático (recomendado)</option>
                {isDebtAccount ? (
                  <>
                    <option value="account">Ya está en el saldo de la cuenta</option>
                    <option value="separate">Es una deuda aparte</option>
                  </>
                ) : null}
              </Select>
            </Field>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {balanceMode === "auto"
                ? isDebtAccount
                  ? "La app usa el saldo de la tarjeta o crédito (que ya tiene el total que debes) y esta deuda queda solo como plan de pago: cuota, fecha de liberación e intereses. No se cuenta dos veces."
                  : "La deuda suma al total con su propia amortización."
                : balanceMode === "account"
                  ? "El saldo de la cuenta ya incluye esta plata. La deuda queda como plan de pago y no se suma otra vez al total."
                  : "Esta deuda suma al total con su amortización y el saldo de esa cuenta se excluye del total."}
            </p>
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-border p-3 text-[11px] text-muted-foreground">
            Vincula esta deuda a una cuenta para que la app no la cuente dos veces (una en el
            saldo de la cuenta y otra en el módulo de deudas).
          </p>
        )}

        {members.length > 0 ? (
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium">Partes de otras personas</p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  Si parte de esta deuda es de un familiar o amigo, asígnala aquí: el saldo con el
                  banco no cambia y a ti te queda solo tu parte.
                </p>
              </div>
              <Segmented
                value={shareUnit}
                onChange={(value) => changeShareUnit(value)}
                options={[
                  { value: "pct", label: "%" },
                  { value: "amount", label: "$" },
                ]}
                className="w-24 shrink-0"
              />
            </div>

            {shareRows.map((row, index) => (
              <div key={index} className="flex items-center gap-2">
                <Select
                  value={row.memberId}
                  onChange={(event) =>
                    setShareRows((current) =>
                      current.map((item, i) =>
                        i === index
                          ? { ...item, memberId: Number(event.target.value) }
                          : item,
                      ),
                    )
                  }
                  className="min-w-0 flex-1"
                >
                  <option value="">Persona…</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </Select>
                <Input
                  value={row.value}
                  onChange={(event) =>
                    setShareRows((current) =>
                      current.map((item, i) =>
                        i === index ? { ...item, value: event.target.value } : item,
                      ),
                    )
                  }
                  inputMode="decimal"
                  placeholder={shareUnit === "pct" ? "%" : "Monto"}
                  className="w-24 shrink-0"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0 text-muted-foreground hover:text-negative"
                  onClick={() => removeShareRow(index)}
                  aria-label="Quitar"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}

            <Button
              variant="outline"
              size="sm"
              className="self-start"
              onClick={addShareRow}
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar persona
            </Button>

            <div className="rounded-lg border border-border bg-card/50 p-2 text-[10px]">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Tu parte</span>
                <span className="tabular font-medium text-primary">
                  {mySharePct.toFixed(1)}%
                  {obligation > 0 ? ` · ${formatMoney(myShareAmount)}` : ""}
                </span>
              </div>
              {assignedAmount > 0 ? (
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-muted-foreground">Otras personas</span>
                  <span className="tabular font-medium">
                    {(100 - mySharePct).toFixed(1)}%
                    {obligation > 0 ? ` · ${formatMoney(assignedAmount)}` : ""}
                  </span>
                </div>
              ) : null}
              {shareOverflow ? (
                <p className="mt-1 text-negative">Las partes superan el total de la deuda.</p>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="mt-3">
          <Field label="Notas">
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Detalles, número de obligación, condiciones…"
            />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? (
              "Guardando…"
            ) : (
              <>
                <Save className="h-4 w-4" />
                Guardar deuda
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
