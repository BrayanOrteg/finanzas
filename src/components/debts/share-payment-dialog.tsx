"use client";

import { useEffect, useState, useTransition } from "react";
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

export function SharePaymentDialog({
  share,
  accounts,
  defaultAccountId,
  trigger,
}: {
  share: DebtShare;
  accounts: Account[];
  defaultAccountId?: number | null;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(
    share.pending ? centsToInput(share.pending) : "",
  );
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<number | "">(
    defaultAccountId ?? accounts[0]?.id ?? "",
  );
  const [createMovement, setCreateMovement] = useState(true);
  const [notes, setNotes] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  // Firma estable para no depender de la identidad del array en cada render.
  const accountsSignature = accounts.map((account) => account.id).join(",");

  useEffect(() => {
    if (!open) return;
    setAmount(share.pending ? centsToInput(share.pending) : "");
    setDate(todayISO());
    setAccountId(defaultAccountId ?? accounts[0]?.id ?? "");
    setCreateMovement(true);
    setNotes("");
  }, [open, share.pending, defaultAccountId, accountsSignature]);

  const parsed = parseAmountToCents(amount);
  const selectedAccount = accounts.find((account) => account.id === Number(accountId));
  const isCard =
    selectedAccount && ["credit_card", "loan"].includes(selectedAccount.type);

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
        accountId: accountId ? Number(accountId) : null,
        createMovement,
        notes: notes || null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Abono registrado");
      setOpen(false);
      router.refresh();
    });
  }

  function removePayment(id: number) {
    if (!window.confirm("¿Eliminar este abono? También se borra el movimiento vinculado.")) {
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
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm" className="h-7 text-[10px]">
            <HandCoins className="h-3 w-3" />
            Abonar
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Abono de {share.member_name ?? "familiar"}</DialogTitle>
          <DialogDescription>
            {share.debt_name ?? share.account_name ?? "Deuda compartida"} · pendiente{" "}
            {formatMoney(share.pending ?? 0)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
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

          <Field
            label="¿Dónde entró el dinero?"
            hint={
              isCard
                ? "Va directo a la tarjeta: baja la deuda del banco y no toca tu liquidez."
                : "Entra a tu cuenta y tú pagas la tarjeta aparte."
            }
          >
            <Select
              value={accountId}
              onChange={(event) => setAccountId(Number(event.target.value))}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {formatMoney(account.balance)}
                </option>
              ))}
            </Select>
          </Field>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-border bg-background/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <input
              type="checkbox"
              checked={createMovement}
              onChange={(event) => setCreateMovement(event.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
            />
            <span>
              <span className="font-medium text-foreground">
                Registrar el movimiento en la cuenta
              </span>
              <br />
              {createMovement
                ? isCard
                  ? "Se crea un ingreso en la tarjeta para que su saldo baje solo."
                  : "Se crea un ingreso en la cuenta seleccionada."
                : "Solo se anota el abono; el movimiento lo registras tú."}
            </span>
          </label>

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
                      {payment.account_name ?? "sin cuenta"}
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
