"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  CreditCard,
  Landmark,
  Percent,
  Wallet,
} from "lucide-react";
import type { Account, FamilyMember } from "@/lib/types";
import type { DebtOverview, DebtOverviewItem } from "@/lib/queries";
import { formatDate, humanMonthDiff, monthsBetween, nowMonthKey, todayISO } from "@/lib/finance/dates";
import { debtUserFraction } from "@/lib/finance/calendar";
import { formatMoney, formatPercent } from "@/lib/finance/money";
import { cn } from "@/lib/utils";
import { StatCard } from "@/components/ui/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { DebtCard } from "@/components/debts/debt-card";
import { AccountSharesDialog } from "@/components/debts/account-shares-dialog";
import { UnmodeledDialog } from "@/components/debts/unmodeled-dialog";
import { SharePaymentDialog } from "@/components/debts/share-payment-dialog";
import { PayDueDateDialog, type PayableRow } from "@/components/debts/pay-due-date-dialog";
import { undoDebtPaymentBatch } from "@/lib/actions/debts";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

function EquationRow({
  label,
  value,
  sign,
  tone,
  detail,
}: {
  label: string;
  value: number;
  sign?: string;
  tone?: string;
  detail?: Array<{ label: string; value: number }>;
}) {
  const hasDetail = Boolean(detail && detail.length > 0);
  return (
    <details className="group">
      <summary
        className={cn(
          "flex items-center justify-between gap-2 py-1.5 text-[11px]",
          hasDetail ? "cursor-pointer" : "cursor-default list-none [&::-webkit-details-marker]:hidden",
        )}
      >
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
          <ChevronDown
            className={cn(
              "h-3 w-3 shrink-0 transition-transform group-open:rotate-180",
              hasDetail ? "" : "opacity-0",
            )}
          />
          <span className="truncate">
            {sign ? `${sign} ` : ""}
            {label}
          </span>
        </span>
        <span className={cn("tabular shrink-0 font-medium", tone)}>{formatMoney(value)}</span>
      </summary>
      {hasDetail ? (
        <div className="mb-1 ml-4 border-l border-border pl-3">
          {detail!.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-2 py-0.5 text-[10px] text-muted-foreground"
            >
              <span className="min-w-0 truncate">{row.label}</span>
              <span className="tabular shrink-0">{formatMoney(row.value)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </details>
  );
}

/**
 * Explica la suma de "Tu deuda": saldo del banco menos lo de otras personas y
 * lo que marcaste como que no es tuyo. Cada línea se abre para ver qué la compone.
 */
function DebtEquation({ overview }: { overview: DebtOverview }) {
  const bankAccounts = overview.accounts
    .filter((link) => link.balance < 0)
    .map((link) => ({ label: link.name, value: Math.abs(link.balance) }));

  const othersByMember = new Map<string, number>();
  for (const item of overview.items) {
    for (const share of item.shares) {
      const principal = share.principalPending ?? 0;
      if (principal <= 0) continue;
      const name = share.member_name ?? "Familiar";
      othersByMember.set(name, (othersByMember.get(name) ?? 0) + principal);
    }
  }
  for (const link of overview.accounts) {
    for (const share of link.shares) {
      const principal = share.principalPending ?? 0;
      if (principal <= 0) continue;
      const name = share.member_name ?? "Familiar";
      othersByMember.set(name, (othersByMember.get(name) ?? 0) + principal);
    }
  }

  const mineDetail = overview.items
    .filter((item) => item.myBalance > 0)
    .map((item) => ({ label: item.name, value: item.myBalance }));
  const notMineDetail = overview.unmodeled
    .filter((item) => item.other > 0)
    .map((item) => ({ label: `${item.accountName} (sin registrar)`, value: item.other }));

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-4">
      <p className="text-sm font-semibold">¿De dónde sale tu deuda?</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        Es el saldo del banco menos lo que les corresponde a otras personas y lo que marcaste como
        que no es tuyo. Abre cada línea para ver el detalle.
      </p>
      <div className="mt-3 flex flex-col divide-y divide-border/60">
        <EquationRow
          label="Saldo del banco"
          value={overview.totalBalance}
          detail={bankAccounts}
        />
        <EquationRow
          label="De otras personas (capital)"
          value={overview.thirdPartyPrincipalTotal}
          sign="−"
          tone="text-info"
          detail={Array.from(othersByMember, ([label, value]) => ({ label, value }))}
        />
        <EquationRow
          label="Sin registrar y no tuyo"
          value={overview.unmodeledOtherTotal}
          sign="−"
          tone="text-warning"
          detail={notMineDetail}
        />
        <EquationRow
          label="Tu deuda"
          value={overview.myTotal}
          tone="text-foreground"
          detail={mineDetail}
        />
      </div>
      {overview.overSubscribed.length > 0 ? (
        <p className="mt-2 rounded-lg border border-negative/30 bg-negative/5 p-2 text-[10px] leading-relaxed text-negative">
          Tus planes de pago suman más que el saldo del banco:{" "}
          {overview.overSubscribed.map((item) =>
            `${item.accountName} ${formatMoney(item.plansTotal)} en planes vs ${formatMoney(
              item.balance,
            )} en la cuenta (sobran ${formatMoney(item.overage)})`,
          ).join(" · ")}. Manda el saldo del banco: revisa el aviso de abajo.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Cuotas agrupadas por fecha de vencimiento. Cada fecha muestra lo que cobra
 * el banco y lo que te corresponde a ti (sin las partes de otras personas).
 */
function UpcomingPayments({
  items,
  accounts,
}: {
  items: DebtOverviewItem[];
  accounts: Account[];
}) {
  const [showAll, setShowAll] = useState(false);
  const [undoPending, startUndo] = useTransition();
  const router = useRouter();
  const today = todayISO();
  const dates = useMemo(() => {
    const map = new Map<
      string,
      Array<{
        name: string;
        total: number;
        mine: number;
        pendingMine: number;
        paid: number;
        dest: string | null;
      }>
    >();
    for (const debt of items) {
      if (debt.currentBalance <= 0 && debt.paidDates.length === 0) continue;
      const fraction = debtUserFraction(debt);
      for (const row of debt.schedule.rows) {
        if (row.date < today || row.payment <= 0) continue;
        const paid = debt.paidFractions.get(row.date) ?? 0;
        // Lo que aún te toca: tu fracción menos lo que ya pagaste de esa fila.
        const pendingMine = Math.max(0, Math.round(row.payment * (fraction - paid)));
        // Pagaste tu parte: la fila sale de tu lista aunque la persona deba la
        // suya (esa deuda se sigue viendo en su ficha, no como tu cuota).
        if (pendingMine <= 0) continue;
        const list = map.get(row.date) ?? [];
        list.push({
          name: debt.name,
          total: row.payment,
          mine: Math.round(row.payment * fraction),
          pendingMine,
          paid,
          dest:
            debt.account_id !== null && (debt.account_balance_mode ?? "auto") !== "separate"
              ? debt.accountName
              : null,
        });
        map.set(row.date, list);
      }
    }
    return Array.from(map, ([date, rows]) => ({
      date,
      rows: rows.sort((a, b) => b.total - a.total),
      total: rows.reduce((sum, row) => sum + row.total, 0),
      mine: rows.reduce((sum, row) => sum + row.pendingMine, 0),
      // Filas con parte tuya pendiente: las 100 % ajenas no se pagan con tu plata.
      payable: rows.map((row) => ({
        name: row.name,
        mine: row.pendingMine,
        total: row.total,
        dest: row.dest,
      })),
    }));
  }, [items, today]);

  function undo(date: string, batchId: number) {
    if (!window.confirm(`¿Deshacer el pago del ${formatDate(date, "d MMM yyyy")}? Se quitan las marcas y el movimiento que se registró.`)) {
      return;
    }
    startUndo(async () => {
      const result = await undoDebtPaymentBatch(batchId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Pago deshecho");
      router.refresh();
    });
  }

  if (dates.length === 0) return null;
  const unpaid = dates;
  const visible = showAll ? unpaid : unpaid.slice(0, 6);

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-4">
      <p className="text-sm font-semibold">Pagos por fecha</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        Cuotas que te vencen en cada fecha, con el desglose por deuda. "Tuyo" descuenta las
        partes asignadas a otras personas.
      </p>
      <div className="mt-3 flex flex-col divide-y divide-border/60">
        {visible.map((entry) => (
          <details key={entry.date} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-2 text-[11px] [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-1.5">
                <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                <span className="font-medium capitalize">{formatDate(entry.date, "d MMM yyyy")}</span>
              </span>
              <span className="flex flex-wrap items-center justify-end gap-x-1.5 text-right">
                {entry.payable.length > 0 ? (
                  <PayDueDateDialog
                    dueDate={entry.date}
                    rows={entry.payable}
                    accounts={accounts}
                  />
                ) : null}
                {entry.mine < entry.total ? (
                  <span className="tabular text-muted-foreground">
                    banco {formatMoney(entry.total)}
                  </span>
                ) : null}
                <span className="tabular font-medium">tuyo {formatMoney(entry.mine)}</span>
              </span>
            </summary>
            <div className="mb-2 ml-4 border-l border-border pl-3">
              {entry.rows.map((row) => (
                <div
                  key={row.name}
                  className="flex items-center justify-between gap-2 py-0.5 text-[10px]"
                >
                  <span className="min-w-0 truncate text-muted-foreground">
                    {row.paid > 0 ? <span className="text-positive">◐ </span> : null}
                    {row.name}
                  </span>
                  <span className="flex flex-wrap items-center justify-end gap-x-1.5 text-right">
                    {row.mine < row.total ? (
                      <span className="tabular text-muted-foreground">
                        banco {formatMoney(row.total)}
                      </span>
                    ) : null}
                    <span className="tabular">tuyo {formatMoney(row.pendingMine)}</span>
                  </span>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
      {unpaid.length > 6 ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 h-7 text-[10px]"
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Ver menos" : `Ver todos (${unpaid.length} fechas)`}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Historial de cuotas pagadas. Lo pagado por adelantado se separa del resto:
 * es lo que se revisa cuando el saldo del banco no cuadra.
 */
function PaidHistory({ history }: { history: DebtOverview["paidHistory"] }) {
  const [showAll, setShowAll] = useState(false);
  if (history.length === 0) return null;
  const advance = history.filter((row) => row.advance);
  const past = history.filter((row) => !row.advance);
  const groups: Array<{ title: string; hint: string; rows: typeof history }> = [
    { title: "Pagado por adelantado", hint: "Cuotas que aún no vencían cuando las pagaste.", rows: advance },
    { title: "Cuotas vencidas y pagadas", hint: "Ya vencieron y salieron de tu bolsillo.", rows: past },
  ];
  const visible = (rows: typeof history) => (showAll ? rows : rows.slice(0, 6));
  const total = history.reduce((sum, row) => sum + row.total, 0);

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">Historial de cuotas pagadas</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Cuotas ya pagadas, con su deuda y su fecha. El monto de la derecha es tu parte; el
            de la izquierda en gris, la cuota completa del banco.
          </p>
        </div>
        <span className="tabular shrink-0 text-[11px] font-medium">{formatMoney(total)}</span>
      </div>
      <div className="mt-3 flex flex-col gap-3">
        {groups.map((group) =>
          group.rows.length === 0 ? null : (
            <div key={group.title}>
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {group.title}
              </p>
              <p className="text-[10px] text-muted-foreground">{group.hint}</p>
              <div className="mt-1.5 flex flex-col divide-y divide-border/60">
                {visible(group.rows).map((row) => (
                  <div
                    key={`${row.debtId}-${row.dueDate}`}
                    className="flex items-center justify-between gap-2 py-1.5 text-[11px]"
                  >
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="tabular shrink-0 text-muted-foreground">
                        {formatDate(row.dueDate, "d MMM yy")}
                      </span>
                      <span className="min-w-0 truncate">{row.debtName}</span>
                    </span>
                    <span className="flex shrink-0 items-baseline gap-2">
                      {row.paid < row.total ? (
                        <span className="tabular text-[10px] text-muted-foreground">
                          de {formatMoney(row.total)}
                        </span>
                      ) : null}
                      <span className="tabular font-medium">{formatMoney(row.paid)}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ),
        )}
      </div>
      {history.length > 12 ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 h-7 text-[10px]"
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Ver menos" : `Ver todo el historial (${history.length})`}
        </Button>
      ) : null}
    </div>
  );
}

export function DebtsBoard({
  overview,
  accounts,
  members = [],
}: {
  overview: DebtOverview;
  accounts: Account[];
  members?: FamilyMember[];
}) {
  const [filter, setFilter] = useState<string>("all");
  const [onlyCounted, setOnlyCounted] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const accountsById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account])),
    [accounts],
  );
  const allAccountShares = useMemo(
    () => overview.accounts.flatMap((link) => link.shares),
    [overview.accounts],
  );

  const items = useMemo(() => {
    return overview.items.filter((item) => {
      if (onlyCounted && !item.counted) return false;
      // "Solo las mías": deja fuera las deudas que son 100 % de otra persona.
      if (onlyMine && item.myBalance <= 0) return false;
      if (filter === "all") return true;
      if (filter === "none") return item.accountId === null;
      return String(item.accountId) === filter;
    });
  }, [overview.items, filter, onlyCounted, onlyMine]);


  // Mismo criterio que overview.totalPayment: cuota + abono extra.
  const totalPayment = items.reduce(
    (sum, item) => sum + item.payment + item.extra_payment,
    0,
  );
  const totalInterest = items.reduce((sum, item) => sum + item.remainingInterest, 0);
  const myBalanceFiltered = items.reduce((sum, item) => sum + item.myBalance, 0);
  const totalBalance = items.reduce(
    (sum, item) => sum + (item.counted ? item.effectiveBalance : 0),
    0,
  );
  const weightedRate =
    totalBalance > 0
      ? items.reduce(
          (sum, item) =>
            sum + (item.counted ? item.effectiveBalance * item.annual_rate_ea : 0),
          0,
        ) / totalBalance
      : 0;
  const payoffDates = items
    .map((item) => item.payoffDate)
    .filter((date): date is string => Boolean(date))
    .sort();
  const freedomDate = payoffDates.length ? payoffDates[payoffDates.length - 1] : null;
  const monthsToFreedom = freedomDate
    ? Math.max(0, monthsBetween(nowMonthKey(), freedomDate.slice(0, 7)))
    : 0;

  const accountOptions = [
    { value: "all", label: "Todas las deudas" },
    { value: "none", label: "Sin cuenta vinculada" },
    ...accounts
      .filter((account) => ["credit_card", "loan"].includes(account.type))
      .map((account) => ({ value: String(account.id), label: account.name })),
  ];

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Tu deuda"
          value={formatMoney(overview.myTotal)}
          icon={CreditCard}
          accent="negative"
          hint={
            <span>
              Banco: {formatMoney(overview.totalBalance)}
              {overview.thirdPartyPrincipalTotal > 0
                ? ` · de otros ${formatMoney(overview.thirdPartyPrincipalTotal)}`
                : ""}
              {overview.unmodeledOtherTotal > 0
                ? ` · no tuyo ${formatMoney(overview.unmodeledOtherTotal)}`
                : ""}
            </span>
          }
        />
        <StatCard
          label="Cuota mensual"
          value={formatMoney(overview.totalPayment)}
          icon={Wallet}
          accent="warning"
          hint={
            <span>
              {overview.totalPaymentMine < overview.totalPayment
                ? `Tu parte: ${formatMoney(overview.totalPaymentMine)} · `
                : ""}
              Tasa promedio {formatPercent(weightedRate)} EA
            </span>
          }
        />
        <StatCard
          label="Intereses restantes"
          value={formatMoney(overview.totalInterest)}
          icon={Percent}
          accent="negative"
          hint={<span>Si mantienes el plan actual</span>}
        />
        <StatCard
          label="Libre de deudas"
          value={freedomDate ? formatDate(freedomDate, "MMM yyyy") : "—"}
          icon={CalendarClock}
          accent="positive"
          hint={<span>{humanMonthDiff(monthsToFreedom)} al ritmo actual</span>}
        />
      </div>

      <DebtEquation overview={overview} />

      <UpcomingPayments items={overview.items} accounts={accounts} />
      <PaidHistory history={overview.paidHistory} />

      {overview.overSubscribed.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-negative/30 bg-negative/5 p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <AlertTriangle className="h-4 w-4 shrink-0 text-negative" />
            El saldo de la cuenta no alcanza para tus planes de pago
          </p>
          {overview.overSubscribed.map((item) => (
            <div key={item.accountId} className="text-[11px] leading-relaxed text-muted-foreground">
              <p>
                En <span className="font-medium text-foreground">{item.accountName}</span> las
                deudas vinculadas suman{" "}
                <span className="tabular font-medium text-foreground">
                  {formatMoney(item.plansTotal)}
                </span>{" "}
                pero la cuenta debe{" "}
                <span className="tabular font-medium text-foreground">
                  {formatMoney(item.balance)}
                </span>
                : sobran{" "}
                <span className="tabular font-medium text-negative">
                  {formatMoney(item.overage)}
                </span>
                .
              </p>
              {item.suspects.length > 0 ? (
                <div className="mt-2 rounded-lg border border-negative/30 bg-negative/5 p-2">
                  <p className="text-[10px] font-medium text-foreground">
                    La diferencia está aquí: estas deudas nacieron de una compra del plan y su plan
                    de pagos es más grande que el gasto que se registró.
                  </p>
                  {item.suspects.map((suspect) => (
                    <div
                      key={suspect.name}
                      className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 text-[10px]"
                    >
                      <span className="min-w-0 font-medium text-foreground">{suspect.name}</span>
                      <span className="flex flex-wrap items-center gap-x-1.5 text-right">
                        <span className="text-muted-foreground">
                          gasto {formatMoney(suspect.spent)}
                        </span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground">
                          planea {formatMoney(suspect.plan)}
                        </span>
                        <span className="tabular font-medium text-negative">
                          {formatMoney(Math.abs(suspect.plan - suspect.spent))}{" "}
                          {suspect.plan > suspect.spent ? "sin registrar" : "de más"}
                        </span>
                      </span>
                    </div>
                  ))}
                  <p className="mt-1.5 text-[10px] text-muted-foreground">
                    Registra el gasto que falta (Movimientos → gasto en {item.accountName}) o corrige
                    el capital en <em>Editar deuda</em>.
                  </p>
                </div>
              ) : (
                <p className="mt-1">
                  Una de estas deudas está planeada sobre la tarjeta pero su compra no entró en el
                  saldo de la tarjeta. Empieza por las más recientes:{" "}
                  <span className="text-foreground">
                    {item.debtNames.slice(0, 3).join(", ")}
                  </span>
                  {item.debtNames.length > 3 ? (
                    <span className="text-muted-foreground">
                      {" "}
                      y {item.debtNames.length - 3} más
                    </span>
                  ) : null}
                  . O registras ese gasto en la cuenta (Movimientos → gasto en {item.accountName}),
                  o en <em>Editar deuda → Cómo se cuenta</em> la marcas como deuda aparte.
                </p>
              )}
            </div>
          ))}
        </div>
      ) : null}

      {overview.overlaps.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-warning/30 bg-warning/5 p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <AlertTriangle className="h-4 w-4 text-warning" />
            Estas cuentas y deudas no coinciden
          </p>
          <p className="text-[11px] text-muted-foreground">
            Esta deuda es más grande que el saldo de la cuenta a la que está vinculada. Revisa si el
            saldo de la cuenta está desactualizado o si la deuda debería estar en otra cuenta.
          </p>
          {overview.overlaps.map((overlap) => (
            <div
              key={`${overlap.accountId}-${overlap.debtId}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 px-3 py-2 text-[11px]"
            >
              <span className="text-muted-foreground">
                <span className="font-medium text-foreground">{overlap.accountName}</span> vs{" "}
                {overlap.debtName}
              </span>
              <span className="tabular font-medium">
                {formatMoney(Math.abs(overlap.accountBalance))} en la cuenta ·{" "}
                {formatMoney(overlap.debtBalance)} en la deuda
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {overview.accounts.length > 0 ? (
        <div className="rounded-2xl border border-border bg-card/70 p-4">
          <p className="text-sm font-semibold">Saldos de tarjetas y créditos</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            El saldo de estas cuentas ya es una deuda. Si la vinculas a una deuda del módulo, la
            app cuenta la plata una sola vez.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {overview.accounts
              .filter((link) => link.balance < 0 || link.debtIds.length > 0)
              .map((link) => (
                <div
                  key={link.id}
                  className={cn(
                    "rounded-xl border p-3",
                    link.counted
                      ? "border-border bg-background/40"
                      : "border-info/25 bg-info/5",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium">{link.name}</p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {link.debtNames.length > 0
                          ? `Vinculada a ${link.debtNames.length === 1 ? `“${link.debtNames[0]}”` : `${link.debtNames.length} deudas`}`
                          : "Sin deuda vinculada en el módulo"}
                      </p>
                    </div>
                    <Landmark className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="tabular text-sm font-semibold text-negative">
                      {formatMoney(Math.abs(link.balance))}
                    </span>
                    <Badge tone={link.counted ? "muted" : "info"}>
                      {link.balance >= 0
                        ? "Sin saldo de deuda"
                        : link.counted
                          ? "Cuenta al total"
                          : "Ya está en la deuda"}
                    </Badge>
                  </div>
                  {link.reason ? (
                    <p className="mt-1.5 text-[10px] text-muted-foreground">{link.reason}</p>
                  ) : null}

                  {link.shares.length > 0 ? (
                    <div className="mt-2 rounded-lg border border-info/25 bg-info/5 p-2 text-[10px]">
                      {link.shares.map((share) => (
                        <div
                          key={share.id}
                          className="flex items-center justify-between gap-2 py-0.5"
                        >
                          <span className="min-w-0 truncate">{share.member_name}</span>
                          <span className="flex shrink-0 items-center gap-1">
                            <span className="tabular">
                              {share.pending && share.pending > 0
                                ? formatMoney(share.pending)
                                : "Pagado"}
                            </span>
                            {share.pending && share.pending > 0 ? (
                              <SharePaymentDialog
                                share={share}
                                accounts={accounts}
                                defaultAccountId={link.id}
                              />
                            ) : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="mt-2 flex items-center justify-between gap-2">
                    {accountsById.get(link.id) ? (
                      <AccountSharesDialog
                        account={accountsById.get(link.id)!}
                        members={members}
                        shares={allAccountShares}
                      />
                    ) : null}
                    {link.thirdPartyPending > 0 ? (
                      <span className="text-[10px] text-muted-foreground">
                        Te deben {formatMoney(link.thirdPartyPending)}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
          </div>
        </div>
      ) : null}

      {overview.unmodeled.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/5 p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <AlertTriangle className="h-4 w-4 text-warning" />
            Saldo de tarjetas sin cuotas detalladas
          </p>
          {overview.unmodeled.map((item) => (
            <div
              key={item.accountId}
              className="rounded border border-border bg-card/60 p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px]">
                    <span className="font-medium text-foreground">{item.accountName}</span> debe{" "}
                    <span className="font-medium text-foreground">
                      {formatMoney(item.balance)}
                    </span>{" "}
                    sin registrar como deuda.
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {item.other > 0
                      ? `De eso, ${formatMoney(item.other)} marcaste que no te corresponde; te corresponden ${formatMoney(item.mine)}.`
                      : "Todo ese saldo cuenta como tuyo."}
                  </p>
                </div>
                <UnmodeledDialog
                  accountId={item.accountId}
                  accountName={item.accountName}
                  balance={item.balance}
                  other={item.other}
                />
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                No tiene cuotas ni fecha de liberación conocidas. Agrégalo como deuda para que el
                plan de pago y la proyección sean exactos.
              </p>
            </div>
          ))}
        </div>
      ) : null}

      {overview.mixedLinks.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-info/30 bg-info/5 p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <AlertTriangle className="h-4 w-4 text-info" />
            Deudas con conteo mixto en la misma cuenta
          </p>
          {overview.mixedLinks.map((mixed) => (
            <p key={mixed.accountId} className="text-[11px] text-muted-foreground">
              En <span className="font-medium text-foreground">{mixed.accountName}</span> hay
              deudas contadas de formas distintas ({mixed.debtNames.join(", ")}). Revisa en{" "}
              <em>Editar deuda</em> cómo se cuenta cada una para que la plata no se sume dos
              veces.
            </p>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="w-56"
          >
            {accountOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card/60 px-3 py-2 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={onlyCounted}
              onChange={(event) => setOnlyCounted(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--primary)]"
            />
            Solo las que cuentan en el total
          </label>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card/60 px-3 py-2 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={onlyMine}
              onChange={(event) => setOnlyMine(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--primary)]"
            />
            Solo lo que me corresponde
          </label>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {items.length} de {overview.items.length} deudas · {formatMoney(totalPayment)} de cuota
          mensual · <span className="text-foreground">tu parte {formatMoney(myBalanceFiltered)}</span>
        </p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center text-xs text-muted-foreground">
          No hay deudas que coincidan con este filtro.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {items.map((debt) => (
            <DebtCard
              key={debt.id}
              debt={debt}
              accounts={accounts}
              members={members}
            />
          ))}
        </div>
      )}
    </>
  );
}
