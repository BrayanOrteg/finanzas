"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save } from "lucide-react";
import { toast } from "sonner";
import type { Account, Category, RecurringRule, TransactionType } from "@/lib/types";
import { saveRecurringRule } from "@/lib/actions/recurring";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { countOccurrences, firstAnchor, todayISO } from "@/lib/finance/dates";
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
import { Field, Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";

/** Deja solo dígitos para que el campo se pueda borrar y escribir con libertad. */
function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

const INTERVAL_HINT: Record<string, string> = {
  weekly: "Cada cuántas semanas",
  biweekly: "Cada cuántas quincenas",
  monthly: "Cada cuántos meses",
  yearly: "Cada cuántos años",
};

const FREQUENCY_HINT: Record<string, string> = {
  weekly: "Se cobra el día de la semana de la fecha de inicio.",
  biweekly: "Se cobra el día de la semana de la fecha de inicio, cada dos semanas.",
  monthly: "Se cobra el día del mes que indiques.",
  yearly: "Se cobra en el mes y día de la fecha de inicio.",
};

export function RecurringDialog({
  accounts,
  categories,
  initial,
  trigger,
}: {
  accounts: Account[];
  categories: Category[];
  initial?: RecurringRule | null;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<TransactionType>(initial?.type ?? "expense");
  const [name, setName] = useState(initial?.name ?? "");
  const [amount, setAmount] = useState(initial ? centsToInput(initial.amount) : "");
  const [accountId, setAccountId] = useState<number | "">(initial?.account_id ?? accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState<number | "">(
    initial?.to_account_id ??
      accounts.find((account) => account.id !== (initial?.account_id ?? accounts[0]?.id))?.id ??
      "",
  );
  const [categoryId, setCategoryId] = useState<number | "">(initial?.category_id ?? "");
  const [frequency, setFrequency] = useState<"weekly" | "biweekly" | "monthly" | "yearly">(
    initial?.frequency ?? "monthly",
  );
  const [intervalCount, setIntervalCount] = useState(
    initial ? String(initial.interval_count) : "1",
  );
  const [dayOfMonth, setDayOfMonth] = useState(
    initial?.day_of_month ? String(initial.day_of_month) : "",
  );
  const [startDate, setStartDate] = useState(initial?.start_date ?? todayISO());
  const [endDate, setEndDate] = useState(initial?.end_date ?? "");
  const [autoPost, setAutoPost] = useState(Boolean(initial?.auto_post ?? 1));
  const [reserve, setReserve] = useState(Boolean(initial?.reserve));
  const [pausedFrom, setPausedFrom] = useState(initial?.paused_from ?? "");
  const [pausedUntil, setPausedUntil] = useState(initial?.paused_until ?? "");
  const [backfill, setBackfill] = useState(false);
  // El sueldo toma de Ajustes el monto, el día y la frecuencia.
  const managed = Boolean(initial?.managed);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const accountsSignature = accounts.map((account) => account.id).join(",");

  useEffect(() => {
    if (!open) return;
    setType(initial?.type ?? "expense");
    setName(initial?.name ?? "");
    setAmount(initial ? centsToInput(initial.amount) : "");
    setAccountId(initial?.account_id ?? accounts[0]?.id ?? "");
    setToAccountId(
      initial?.to_account_id ??
        accounts.find((account) => account.id !== (initial?.account_id ?? accounts[0]?.id))?.id ??
        "",
    );
    setCategoryId(initial?.category_id ?? "");
    setFrequency(initial?.frequency ?? "monthly");
    setIntervalCount(initial ? String(initial.interval_count) : "1");
    setDayOfMonth(initial?.day_of_month ? String(initial.day_of_month) : "");
    setStartDate(initial?.start_date ?? todayISO());
    setEndDate(initial?.end_date ?? "");
    setAutoPost(Boolean(initial?.auto_post ?? 1));
    setReserve(Boolean(initial?.reserve));
    setPausedFrom(initial?.paused_from ?? "");
    setPausedUntil(initial?.paused_until ?? "");
    setBackfill(false);
  }, [open, initial, accountsSignature]);

  const parsedAmount = parseAmountToCents(amount);
  const filteredCategories = categories.filter((category) => category.kind === type);
  const intervalValue = Number(intervalCount);
  const dayValue = dayOfMonth ? Number(dayOfMonth) : null;
  const dayFromStart = Number(startDate.slice(8, 10) || 1);
  const effectiveDay = dayValue ?? dayFromStart;
  const isReserve = type === "expense" && reserve;
  // Al crear con inicio pasado: cuántos pagos quedaron antes de hoy.
  const pastCount =
    initial || isReserve || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || startDate >= todayISO()
      ? 0
      : (() => {
          const recurrence = {
            frequency,
            interval_count: Number.isInteger(intervalValue) && intervalValue > 0 ? intervalValue : 1,
            day_of_month: frequency === "monthly" ? dayValue : null,
          };
          return countOccurrences(firstAnchor(startDate, recurrence), todayISO(), recurrence);
        })();

  function submit() {
    if (!name.trim()) {
      toast.error("Escribe un nombre");
      return;
    }
    if (!parsedAmount || parsedAmount <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    if (!accountId) {
      toast.error("Selecciona una cuenta");
      return;
    }
    if (type === "transfer" && (!toAccountId || toAccountId === accountId)) {
      toast.error("Selecciona una cuenta destino distinta");
      return;
    }
    if (!Number.isInteger(intervalValue) || intervalValue < 1 || intervalValue > 12) {
      toast.error("El campo “Cada” debe estar entre 1 y 12");
      return;
    }
    if (frequency === "monthly" && dayValue !== null && (dayValue < 1 || dayValue > 31)) {
      toast.error("El día del mes debe estar entre 1 y 31");
      return;
    }
    if (pausedFrom && pausedUntil && pausedFrom > pausedUntil) {
      toast.error("La pausa termina antes de empezar");
      return;
    }

    startTransition(async () => {
      const result = await saveRecurringRule({
        id: initial?.id,
        name,
        type,
        amount: parsedAmount,
        accountId: Number(accountId),
        toAccountId: type === "transfer" ? Number(toAccountId) : null,
        categoryId: type === "transfer" ? null : categoryId ? Number(categoryId) : null,
        frequency,
        intervalCount: intervalValue,
        dayOfMonth: frequency === "monthly" ? dayValue : null,
        startDate,
        endDate: endDate || null,
        autoPost,
        reserve: isReserve,
        backfill: pastCount > 0 && backfill,
        pausedFrom: isReserve ? null : pausedFrom || null,
        pausedUntil: isReserve ? null : pausedUntil || null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(initial ? "Recurrente actualizado" : "Recurrente creado");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            <Plus className="h-3.5 w-3.5" />
            Nuevo recurrente
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? "Editar recurrente" : "Nuevo movimiento recurrente"}</DialogTitle>
          <DialogDescription>
            Se registra solo en la fecha programada, o aparta la plata hasta que la uses.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {managed ? (
            <p className="rounded-xl border border-border bg-background/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              Es la regla de tu sueldo. El monto y el día se cambian en Ajustes → Perfil.
            </p>
          ) : (
            <Segmented
              value={type}
              onChange={(next) => {
                setType(next);
                setCategoryId("");
              }}
              options={[
                { value: "expense", label: "Gasto", tone: "negative" },
                { value: "income", label: "Ingreso", tone: "positive" },
                { value: "transfer", label: "Transferencia", tone: "info" },
              ]}
            />
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre">
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ej. Arriendo"
                maxLength={80}
              />
            </Field>
            <Field label="Monto">
              <Input
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="0"
                disabled={managed}
              />
            </Field>
          </div>
          {parsedAmount && parsedAmount > 0 ? (
            <p className="-mt-2 text-[11px] text-muted-foreground">{formatMoney(parsedAmount)}</p>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <Field label={type === "transfer" ? "Cuenta origen" : "Cuenta"}>
              <Select
                value={accountId}
                onChange={(event) => setAccountId(Number(event.target.value))}
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </Field>
            {type === "transfer" ? (
              <Field label="Cuenta destino">
                <Select
                  value={toAccountId}
                  onChange={(event) => setToAccountId(Number(event.target.value))}
                >
                  <option value="">Selecciona…</option>
                  {accounts
                    .filter((account) => account.id !== accountId)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                </Select>
              </Field>
            ) : (
              <Field label="Categoría">
                <Select
                  value={categoryId}
                  onChange={(event) => setCategoryId(Number(event.target.value))}
                >
                  <option value="">Sin categoría</option>
                  {filteredCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Frecuencia">
              <Select
                value={frequency}
                disabled={managed}
                onChange={(event) =>
                  setFrequency(event.target.value as "weekly" | "biweekly" | "monthly" | "yearly")
                }
              >
                <option value="weekly">Semanal</option>
                <option value="biweekly">Quincenal</option>
                <option value="monthly">Mensual</option>
                <option value="yearly">Anual</option>
              </Select>
            </Field>
            <Field label="Cada" hint={INTERVAL_HINT[frequency]}>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={12}
                value={intervalCount}
                onChange={(event) => setIntervalCount(digitsOnly(event.target.value))}
                disabled={managed}
                placeholder="1"
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Inicio" hint={FREQUENCY_HINT[frequency]}>
              <Input
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                disabled={managed}
              />
            </Field>
            {frequency === "monthly" ? (
              <Field
                label="Día del mes"
                hint={
                  dayValue
                    ? `Se cobra el día ${effectiveDay} de cada mes`
                    : `Vacío = día de la fecha de inicio (${dayFromStart})`
                }
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={31}
                  value={dayOfMonth}
                  onChange={(event) => setDayOfMonth(digitsOnly(event.target.value))}
                  disabled={managed}
                  placeholder={String(dayFromStart)}
                />
              </Field>
            ) : (
              <div />
            )}
            <Field label="Fin (opcional)">
              <Input
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </Field>
          </div>

          {type === "expense" ? (
            <label className="flex cursor-pointer items-start gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={reserve}
                onChange={(event) => setReserve(event.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
              />
              <span>
                Solo apartar la plata, no descontarla
                <span className="mt-0.5 block text-[10px] leading-relaxed">
                  Se resta de lo disponible, pero sigue en tu cuenta hasta que marques “Lo usé”. Si
                  no la usas, el mes siguiente no se aparta otra vez.
                </span>
              </span>
            </label>
          ) : null}
          {isReserve ? null : (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={autoPost}
                onChange={(event) => setAutoPost(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              Registrar automáticamente cuando llegue la fecha
            </label>
          )}
          {pastCount > 0 ? (
            <label className="flex cursor-pointer items-start gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={backfill}
                onChange={(event) => setBackfill(event.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
              />
              <span>
                Registrar también {pastCount === 1 ? "el movimiento anterior" : `los ${pastCount} movimientos anteriores`} a hoy
                <span className="mt-0.5 block text-[10px] leading-relaxed">
                  Sin marcar, empieza desde hoy y no registra fechas pasadas.
                </span>
              </span>
            </label>
          ) : null}

          {isReserve ? null : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pausar desde (opcional)">
                <Input
                  type="date"
                  value={pausedFrom}
                  onChange={(event) => setPausedFrom(event.target.value)}
                />
              </Field>
              <Field label="Hasta" hint="Vacío = hasta que la reactives">
                <Input
                  type="date"
                  value={pausedUntil}
                  onChange={(event) => setPausedUntil(event.target.value)}
                />
              </Field>
            </div>
          )}

          <DialogFooter className="mt-1">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button onClick={submit} disabled={pending}>
              {pending ? (
                "Guardando…"
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  Guardar recurrente
                </>
              )}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
