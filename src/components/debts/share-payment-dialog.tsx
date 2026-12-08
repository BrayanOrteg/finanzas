"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HandCoins, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Account, DebtShare } from "@/lib/types";
import { deleteSharePayment, registerSharePayment } from "@/lib/actions/debt-shares";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { formatDate, todayISO } from "@/lib/finance/dates";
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
import { Field, Input, Select } from "@/components/ui/input";

type Method = "direct" | "account" | "offset" | "prior";

export function SharePaymentDialog({
  share,
  accounts,
  trigger,
}: {
  share: DebtShare;
  accounts: Account[];
  trigger?: React.ReactNode;
}) {
  const liquid = accounts.filter((account) =>
    ["cash", "bank", "savings"].includes(account.type),
  );
  const card = share.card_id ? (share.card_name ?? "la tarjeta") : null;
  const installments = share.openInstallments ?? [];
  const firstDue = installments[0] ?? null;
  const [open, setOpen] = useState(false);
  const [dueDate, setDueDate] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState<Method>("direct");
  const [accountId, setAccountId] = useState<number | "">("");
  const [cardPaid, setCardPaid] = useState(false);
  const [notes, setNotes] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function handleOpen(next: boolean) {
    if (next) {
      setDueDate(firstDue?.date ?? "");
      setAmount(centsToInput(firstDue?.amount ?? share.pending ?? 0));
      setDate(todayISO());
      setMethod(card ? "direct" : "account");
      setAccountId(liquid[0]?.id ?? "");
      setCardPaid(false);
      setNotes("");
    }
    setOpen(next);
  }

  function pickInstallment(value: string) {
    setDueDate(value);
    const item = installments.find((row) => row.date === value);
    setAmount(centsToInput(item?.amount ?? share.pending ?? 0));
  }

  const picked = installments.find((row) => row.date === dueDate);
  // El campo muestra pesos enteros: si no cambiaste lo sugerido, se usa el valor
  // exacto (si no, $91.820,50 se leería como $91.821 y "superaría" lo pendiente).
  const suggested = picked?.amount ?? share.pending ?? 0;
  const typed = parseAmountToCents(amount);
  const parsed = typed !== null && Math.abs(typed - suggested) < 100 ? suggested : typed;
  const viaYou = method === "account" || method === "offset";
  const paysCard = viaYou && card !== null && cardPaid;
  const needsAccount = method === "account" || paysCard;
  const hint: Record<Method, string> = {
    direct: `Baja el saldo de ${card} y no toca tus cuentas.`,
    account: card
      ? `Entra a tu cuenta. ${card} baja cuando tú la pagues.`
      : "Entra a tu cuenta como abono de esa persona.",
    offset: "No entra plata: se descuenta de algo que tú le debías.",
    prior: "Baja lo que te debe sin crear movimientos. Úsalo si tus saldos ya lo incluyen.",
  };

  function submit() {
    if (!parsed || parsed <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    if (parsed > (share.pending ?? 0)) {
      toast.error("El abono supera lo que falta por pagar");
      return;
    }
    startTransition(async () => {
      const result = await registerSharePayment({
        shareId: share.id,
        date,
        amount: parsed,
        method,
        accountId: method === "account" && accountId ? Number(accountId) : null,
        dueDate: dueDate || null,
        cardPaidFrom: paysCard && accountId ? Number(accountId) : null,
        notes: notes || null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Pago registrado");
      setOpen(false);
      router.refresh();
    });
  }

  function removePayment(id: number) {
    if (!window.confirm("¿Eliminar este abono? También se borran los movimientos que creó.")) {
      return;
    }
    startTransition(async () => {
      const result = await deleteSharePayment(id);
      if (result.ok) {
        toast.success("Abono eliminado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm" className="h-7 text-[10px]">
            <HandCoins className="h-3 w-3" />
            Me pagó
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pago de {share.member_name ?? "familiar"}</DialogTitle>
          <DialogDescription>
            {share.debt_name ?? share.account_name ?? "Deuda compartida"} · pendiente{" "}
            {formatMoney(share.pending ?? 0)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {installments.length > 0 ? (
            <Field label="¿Qué está pagando?">
              <Select value={dueDate} onChange={(event) => pickInstallment(event.target.value)}>
                {installments.map((item) => (
                  <option key={item.date} value={item.date}>
                    Cuota {formatDate(item.date, "d MMM yyyy")} · {formatMoney(item.amount)}
                    {item.date <= todayISO() ? " · vencida" : ""}
                  </option>
                ))}
                <option value="">Abono libre</option>
              </Select>
            </Field>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Monto">
              <Input
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
            <Field label="Fecha">
              <Input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
          </div>
          {parsed && parsed > 0 ? (
            <p className="-mt-1 text-[11px] text-muted-foreground">
              {formatMoney(parsed)} · quedaría pendiente{" "}
              {formatMoney(Math.max(0, (share.pending ?? 0) - parsed))}
            </p>
          ) : null}

          {picked && parsed && parsed < picked.amount ? (
            <p className="-mt-1 text-[11px] text-muted-foreground">
              La cuota queda pagada y los {formatMoney(picked.amount - parsed)} que faltan (por
              ejemplo, intereses) quedan para el final. Si pagó solo una parte, elige
              &quot;Abono libre&quot;.
            </p>
          ) : null}

          <Field label="¿Cómo te pagó?" hint={hint[method]}>
            <Select value={method} onChange={(event) => setMethod(event.target.value as Method)}>
              {card ? <option value="direct">Directo a {card}</option> : null}
              <option value="account">A una cuenta mía</option>
              <option value="offset">Cruce de cuentas</option>
              <option value="prior">Solo anotarlo, sin movimiento</option>
            </Select>
          </Field>

          {viaYou && card ? (
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-border bg-background/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                checked={cardPaid}
                onChange={(event) => setCardPaid(event.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
              />
              <span>
                <span className="font-medium text-foreground">Ya le pagué esto a {card}</span>
                <br />
                {cardPaid
                  ? `Se registra la transferencia de tu cuenta a ${card}.`
                  : `Queda en el historial como "Falta pagar ${card}".`}
              </span>
            </label>
          ) : null}

          {needsAccount ? (
            <Field label={method === "account" ? "Cuenta donde entró" : "Cuenta de donde salió"}>
              <Select
                value={accountId}
                onChange={(event) => setAccountId(Number(event.target.value))}
              >
                {liquid.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} · {formatMoney(account.balance)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          <Field label="Notas (opcional)">
            <Input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Ej. Cuota 4 de 9"
              maxLength={300}
            />
          </Field>

          {share.payments && share.payments.length > 0 ? (
            <div className="rounded-xl border border-border bg-background/40 p-3">
              <p className="text-[11px] font-medium">Abonos registrados</p>
              <div className="mt-2 flex flex-col gap-1">
                {share.payments.slice(0, 6).map((payment) => (
                  <div
                    key={payment.id}
                    className={cn(
                      "flex items-center justify-between gap-2 text-[10px] text-muted-foreground",
                    )}
                  >
                    <span>
                      {formatDate(payment.date, "d MMM yy")} ·{" "}
                      {payment.account_name ?? (payment.method === "offset" ? "cruce" : "anotado")}
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="tabular text-foreground">
                        {formatMoney(payment.amount)}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-negative"
                        onClick={() => removePayment(payment.id)}
                        disabled={pending}
                        aria-label="Eliminar abono"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Guardando…" : <><Save className="h-4 w-4" /> Guardar abono</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
