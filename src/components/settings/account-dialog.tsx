"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";
import type { Account, AccountType } from "@/lib/types";
import { saveAccount } from "@/lib/actions/accounts";
import { centsToInput, parseAmountToCents } from "@/lib/finance/money";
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

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string }> = [
  { value: "cash", label: "Efectivo" },
  { value: "bank", label: "Cuenta bancaria" },
  { value: "savings", label: "Ahorros" },
  { value: "investment", label: "Inversión" },
  { value: "credit_card", label: "Tarjeta de crédito" },
  { value: "loan", label: "Crédito / préstamo" },
];

const COLORS = ["#a51e24", "#c1272d", "#c9a13b", "#c9a13b", "#7a9b43", "#7a9b43", "#3e7d70", "#3e7d70", "#6e2a24", "#c1272d", "#8f8a7a", "#8f8a7a"];

export function AccountDialog({
  initial,
  trigger,
}: {
  initial?: Account | null;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<AccountType>(initial?.type ?? "bank");
  const [balance, setBalance] = useState(
    initial ? centsToInput(Math.abs(initial.initial_balance)) : "",
  );
  const [creditLimit, setCreditLimit] = useState(
    initial?.credit_limit ? centsToInput(initial.credit_limit) : "",
  );
  const [statementDay, setStatementDay] = useState(String(initial?.statement_day ?? ""));
  const [paymentDay, setPaymentDay] = useState(String(initial?.payment_day ?? ""));
  const [color, setColor] = useState(initial?.color ?? "#a51e24");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setType(initial?.type ?? "bank");
    setBalance(initial ? centsToInput(Math.abs(initial.initial_balance)) : "");
    setCreditLimit(initial?.credit_limit ? centsToInput(initial.credit_limit) : "");
    setStatementDay(String(initial?.statement_day ?? ""));
    setPaymentDay(String(initial?.payment_day ?? ""));
    setColor(initial?.color ?? "#a51e24");
  }, [open, initial]);

  const isLiability = type === "credit_card" || type === "loan";

  function submit() {
    if (!name.trim()) {
      toast.error("Escribe un nombre");
      return;
    }
    const absolute = Math.max(0, parseAmountToCents(balance) ?? 0);
    const initialBalance = isLiability ? -absolute : absolute;
    const limit = creditLimit ? parseAmountToCents(creditLimit) : null;

    startTransition(async () => {
      const result = await saveAccount({
        id: initial?.id,
        name,
        type,
        initialBalance,
        creditLimit: limit && limit > 0 ? limit : null,
        statementDay: statementDay ? Number(statementDay) : null,
        paymentDay: paymentDay ? Number(paymentDay) : null,
        color,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(initial ? "Cuenta actualizada" : "Cuenta creada");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? "Editar cuenta" : "Nueva cuenta"}</DialogTitle>
          <DialogDescription>
            {isLiability
              ? "Para tarjetas y créditos, el saldo se registra como deuda (valor negativo en tu patrimonio)."
              : "Registra el saldo con el que empiezas a llevar el control."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nombre">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ej. Bancolombia"
              maxLength={80}
            />
          </Field>
          <Field label="Tipo">
            <Select value={type} onChange={(event) => setType(event.target.value as AccountType)}>
              {ACCOUNT_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={isLiability ? "Deuda actual" : "Saldo inicial"}>
            <Input
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
              inputMode="decimal"
              placeholder="0"
            />
          </Field>
          <Field label="Color">
            <div className="flex flex-wrap gap-1.5">
              {COLORS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setColor(option)}
                  className={`h-7 w-7 rounded-lg border-2 transition-transform ${
                    color === option ? "scale-110 border-foreground" : "border-transparent"
                  }`}
                  style={{ background: option }}
                  aria-label={`Color ${option}`}
                />
              ))}
            </div>
          </Field>
          {type === "credit_card" ? (
            <>
              <Field label="Cupo total">
                <Input
                  value={creditLimit}
                  onChange={(event) => setCreditLimit(event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Día de corte">
                  <Input
                    type="number"
                    min={1}
                    max={31}
                    value={statementDay}
                    onChange={(event) => setStatementDay(event.target.value)}
                    placeholder="20"
                  />
                </Field>
                <Field label="Día de pago">
                  <Input
                    type="number"
                    min={1}
                    max={31}
                    value={paymentDay}
                    onChange={(event) => setPaymentDay(event.target.value)}
                    placeholder="15"
                  />
                </Field>
              </div>
            </>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Guardando…" : <><Save className="h-4 w-4" /> Guardar cuenta</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
