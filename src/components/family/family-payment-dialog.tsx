"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HandCoins, Save } from "lucide-react";
import { toast } from "sonner";
import type { Account, FamilyEntry } from "@/lib/types";
import { registerFamilyPayment } from "@/lib/actions/family";
import { todayISO } from "@/lib/finance/dates";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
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

export function FamilyPaymentDialog({
  entry,
  accounts,
  trigger,
}: {
  entry: FamilyEntry;
  accounts: Account[];
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const remaining = Math.max(0, entry.amount - entry.paid_amount);
  const [amount, setAmount] = useState(centsToInput(remaining));
  const [date, setDate] = useState(todayISO());
  // Por defecto, la cuenta donde se hizo el préstamo. "" = sin movimiento.
  const defaultAccount = String(
    accounts.find((account) => account.id === entry.account_id)?.id ?? accounts[0]?.id ?? "",
  );
  const [accountId, setAccountId] = useState(defaultAccount);
  const theyPay = entry.direction === "they_owe_me";
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    setAmount(centsToInput(remaining));
    setDate(todayISO());
    setAccountId(defaultAccount);
  }, [open, remaining, defaultAccount]);

  // El campo muestra pesos enteros: si no lo cambiaste, se usa el valor exacto.
  const typed = parseAmountToCents(amount);
  const parsed = typed !== null && Math.abs(typed - remaining) < 100 ? remaining : typed;

  function submit() {
    if (!parsed || parsed <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    startTransition(async () => {
      const result = await registerFamilyPayment({
        entryId: entry.id,
        amount: parsed,
        date,
        accountId: accountId ? Number(accountId) : null,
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

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            <HandCoins className="h-3.5 w-3.5" />
            Abonar
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Registrar abono</DialogTitle>
          <DialogDescription>
            {entry.member_name} · {entry.description || "Registro familiar"}
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-border bg-background/40 p-3 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Total</span>
            <span className="tabular">{formatMoney(entry.amount)}</span>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-muted-foreground">Abonado</span>
            <span className="tabular text-positive">{formatMoney(entry.paid_amount)}</span>
          </div>
          <div className="mt-1 flex items-center justify-between border-t border-border pt-1">
            <span className="text-muted-foreground">Pendiente</span>
            <span className="tabular font-medium">{formatMoney(remaining)}</span>
          </div>
        </div>
        <div className="mt-3 flex flex-col gap-3">
          <Field label="Monto del abono">
            <Input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              autoFocus
            />
          </Field>
          {parsed && parsed > 0 ? (
            <p className="-mt-2 text-[11px] text-muted-foreground">{formatMoney(parsed)}</p>
          ) : null}
          <Field label="Fecha">
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field
            label={theyPay ? "¿A qué cuenta entró?" : "¿De qué cuenta salió?"}
            hint={
              accountId
                ? "Se registra el movimiento y cambia el saldo de esa cuenta."
                : "Solo baja lo pendiente; ninguna cuenta cambia."
            }
          >
            <Select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              {accounts.map((account) => (
                <option key={account.id} value={String(account.id)}>
                  {account.name} · {formatMoney(account.balance)}
                </option>
              ))}
              <option value="">Cruce de cuentas, sin movimiento</option>
            </Select>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Guardando…" : <><Save className="h-4 w-4" /> Registrar abono</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
