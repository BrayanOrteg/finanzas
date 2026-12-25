"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarClock, Check, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Account, Category, RecurringRule } from "@/lib/types";
import {
  deleteRecurringRule,
  dismissSalaryAdoptionNotice,
  postDueRecurring,
  postRecurringNow,
  releaseReserve,
  setRecurringActive,
  setRecurringSkipped,
} from "@/lib/actions/recurring";
import { advanceRecurring, formatDate, monthRange, nowMonthKey, todayISO } from "@/lib/finance/dates";
import { isSkippedOn, ruleStatus, type RuleStatus } from "@/lib/finance/calendar";
import { formatMoney } from "@/lib/finance/money";
import { reserveIsOpen } from "@/lib/finance/reserves";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ReserveUseDialog } from "@/components/transactions/reserve-use-dialog";
import { RecurringDialog } from "@/components/transactions/recurring-dialog";

const FREQUENCY_LABEL: Record<string, string> = {
  weekly: "Semanal",
  biweekly: "Quincenal",
  monthly: "Mensual",
  yearly: "Anual",
};

const STATUS_BADGE: Record<RuleStatus, { label: string; tone: "positive" | "muted" | "info" }> = {
  active: { label: "Activo", tone: "positive" },
  paused: { label: "Pausado", tone: "muted" },
  paused_range: { label: "En pausa", tone: "muted" },
  ended: { label: "Terminado", tone: "muted" },
};

const short = (iso: string) => formatDate(iso, "d MMM yyyy");

/** Texto de la pausa por fechas, o null si no tiene. */
function pauseRangeLabel(rule: RecurringRule, today: string): string | null {
  if (!rule.paused_from) return null;
  if (rule.paused_from > today) {
    return rule.paused_until
      ? `Pausa programada del ${short(rule.paused_from)} al ${short(rule.paused_until)}`
      : `Pausa programada desde ${short(rule.paused_from)}`;
  }
  return rule.paused_until
    ? `Pausada del ${short(rule.paused_from)} al ${short(rule.paused_until)}`
    : `Pausada desde ${short(rule.paused_from)}`;
}

/**
 * Próxima fecha visible y cuántas ocurrencias quedaron vencidas sin registrar.
 * Se saltan la fecha marcada como pagada y las que caen en la pausa.
 */
function recurringScheduleInfo(rule: RecurringRule, today: string) {
  let cursor = rule.next_run;
  let overdue = 0;
  let guard = 0;
  while (guard < 600) {
    if (rule.end_date && cursor > rule.end_date) break;
    const skipped = isSkippedOn(rule, cursor);
    if (cursor >= today && !skipped) break;
    if (cursor < today && !skipped) overdue += 1;
    cursor = advanceRecurring(cursor, rule);
    guard += 1;
  }
  return { next: cursor, overdue };
}

export function RecurringSection({
  rules,
  accounts,
  categories,
  pausedDuplicates,
}: {
  rules: RecurringRule[];
  accounts: Account[];
  categories: Category[];
  /** Reglas que la app pausó porque duplicaban el sueldo. */
  pausedDuplicates: number[];
}) {
  const duplicated = rules.filter((rule) => pausedDuplicates.includes(rule.id));
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<number | null>(null);
  const today = todayISO();
  const monthEnd = monthRange(nowMonthKey()).end;

  function run(action: () => Promise<{ ok: boolean; error?: string }>, success: string, id?: number) {
    setBusy(id ?? null);
    startTransition(async () => {
      const result = await action();
      setBusy(null);
      if (result.ok) {
        toast.success(success);
        router.refresh();
      } else {
        toast.error(result.error ?? "No se pudo completar");
      }
    });
  }

  function applyDue() {
    setBusy(null);
    startTransition(async () => {
      const result = await postDueRecurring();
      if (!result.ok) {
        toast.error(result.error ?? "No se pudieron aplicar los recurrentes");
        return;
      }
      toast.success(
        result.data?.posted
          ? `${result.data.posted} movimientos registrados`
          : "No había recurrentes pendientes",
      );
      router.refresh();
    });
  }

  return (
    <div className="rounded-2xl border border-border bg-card/70">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <RefreshCw className="h-4 w-4 text-info" />
            Movimientos recurrentes
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Salario, arriendo, suscripciones y cuotas fijas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={applyDue}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Aplicar pendientes
          </Button>
          <RecurringDialog accounts={accounts} categories={categories} />
        </div>
      </div>

      {duplicated.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 bg-warning/5 px-4 py-3 text-xs">
          <p className="min-w-0 flex-1 text-muted-foreground">
            La app pausó {duplicated.length === 1 ? "esta regla" : "estas reglas"} porque{" "}
            {duplicated.length === 1 ? "duplicaba" : "duplicaban"} tu sueldo:{" "}
            <span className="font-medium text-foreground">
              {duplicated
                .map((rule) => `${rule.name} (${formatMoney(rule.amount)})`)
                .join(", ")}
            </span>
            . Si alguna sí era otro ingreso, actívala de nuevo.
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => run(dismissSalaryAdoptionNotice, "Aviso cerrado")}
          >
            Entendido
          </Button>
        </div>
      ) : null}

      {rules.length === 0 ? (
        <div className="p-6 text-center text-xs text-muted-foreground">
          No tienes movimientos recurrentes. Crea uno para automatizar tu arriendo o salario.
        </div>
      ) : (
        <div className="divide-y divide-border/60">
          {rules.map((rule) => {
            const status = ruleStatus(rule, today);
            const paidOn = rule.reserve ? null : rule.skipped_on;
            // "Ya pagué" marca el próximo pago, si es de este mes (o ya pasó).
            const canMarkPaid =
              !rule.reserve && !paidOn && status !== "ended" && rule.next_run <= monthEnd;
            const reserveOpen =
              Boolean(rule.reserve && rule.active) && reserveIsOpen(rule, today);
            const schedule = recurringScheduleInfo(rule, today);
            const rangeLabel = rule.reserve ? null : pauseRangeLabel(rule, today);
            const stopped = status === "paused" || status === "paused_range";
            return (
            <div
              key={rule.id}
              className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3"
            >
              <div className="flex min-w-0 items-start justify-between gap-3 sm:min-w-0 sm:flex-1">
                <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-xs font-medium">{rule.name}</p>
                  <Badge tone={STATUS_BADGE[status].tone}>{STATUS_BADGE[status].label}</Badge>
                  {rule.reserve ? (
                    reserveOpen ? (
                      <Badge tone="info" title="Sigue en tu cuenta, pero no cuenta como disponible">
                        Apartado
                      </Badge>
                    ) : null
                  ) : paidOn ? (
                    <Badge tone="info" title="Esa fecha no se cuenta ni se registra">
                      <Check className="h-3 w-3" />
                      Pagado ({formatDate(paidOn, "d MMM")})
                    </Badge>
                  ) : schedule.overdue > 0 && !stopped ? (
                    <Badge
                      tone="warning"
                      title="Cuotas vencidas sin registrar. Usa 'Aplicar pendientes' o márcalo como pagado."
                    >
                      {schedule.overdue} pendiente{schedule.overdue === 1 ? "" : "s"}
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {FREQUENCY_LABEL[rule.frequency]}
                  {rule.interval_count > 1 ? ` · cada ${rule.interval_count}` : ""} ·{" "}
                  {rule.reserve
                    ? reserveOpen
                      ? `Apartado desde ${formatDate(rule.next_run, "d MMM yyyy")}`
                      : `Se aparta el ${formatDate(rule.next_run, "d MMM yyyy")}`
                    : status === "ended"
                      ? "Sin pagos pendientes"
                      : status === "paused"
                        ? "No se registra mientras esté pausado"
                        : `Próximo ${short(schedule.next)}`}{" "}
                  · {rule.account_name}
                </p>
                {rangeLabel ? (
                  <p className="text-[10px] text-muted-foreground">{rangeLabel}</p>
                ) : null}
                </div>
                <span
                  className={`tabular shrink-0 text-xs font-medium ${
                    rule.type === "income"
                      ? "text-positive"
                      : rule.type === "transfer"
                        ? "text-info"
                        : "text-negative"
                  }`}
                >
                  {rule.type === "income" ? "+" : rule.type === "transfer" ? "⇄ " : "−"}
                  {formatMoney(rule.amount)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1 sm:shrink-0">
                {rule.reserve ? (
                  <>
                    <ReserveUseDialog rule={rule} />
                    {reserveOpen ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-[10px]"
                        title="La plata vuelve a estar disponible, sin registrar gasto"
                        disabled={pending && busy === rule.id}
                        onClick={() =>
                          run(() => releaseReserve(rule.id), "Plata liberada", rule.id)
                        }
                      >
                        Liberar
                      </Button>
                    ) : null}
                  </>
                ) : paidOn || canMarkPaid ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[10px]"
                    title={
                      paidOn
                        ? "Vuelve a contar ese pago"
                        : `Marca el pago del ${short(rule.next_run)} como hecho por fuera`
                    }
                    disabled={pending && busy === rule.id}
                    onClick={() =>
                      run(
                        () => setRecurringSkipped(rule.id, !paidOn),
                        paidOn ? "Ese pago se vuelve a contar" : "Marcado como pagado",
                        rule.id,
                      )
                    }
                  >
                    <Check className="h-3 w-3" />
                    {paidOn ? "Deshacer" : "Ya pagué"}
                  </Button>
                ) : null}
                <RecurringDialog
                  accounts={accounts}
                  categories={categories}
                  initial={rule}
                  trigger={
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]">
                      Editar
                    </Button>
                  }
                />
                {rule.reserve || stopped || status === "ended" || paidOn === rule.next_run ? null : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label="Registrar ahora"
                    disabled={pending && busy === rule.id}
                    onClick={() =>
                      run(
                        () => postRecurringNow(rule.id),
                        "Movimiento registrado",
                        rule.id,
                      )
                    }
                  >
                    <Play className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label={stopped ? "Activar" : "Pausar"}
                  onClick={() =>
                    run(
                      () => setRecurringActive(rule.id, stopped),
                      stopped ? "Recurrente activado" : "Recurrente pausado",
                      rule.id,
                    )
                  }
                >
                  {stopped ? (
                    <Play className="h-3.5 w-3.5" />
                  ) : (
                    <Pause className="h-3.5 w-3.5" />
                  )}
                </Button>
                {/* La del sueldo volvería a crearse sola: se pausa. */}
                {rule.managed ? null : (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-negative"
                    aria-label="Eliminar"
                    onClick={() => {
                      if (!window.confirm(`¿Eliminar el recurrente "${rule.name}"?`)) return;
                      run(() => deleteRecurringRule(rule.id), "Recurrente eliminado", rule.id);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
