"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Save } from "lucide-react";
import { toast } from "sonner";
import type { RecurringRule } from "@/lib/types";
import { spendReserve } from "@/lib/actions/recurring";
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
import { Field, Input } from "@/components/ui/input";

/** "Lo usé": convierte un apartado en un gasto real, por lo que de verdad salió. */
export function ReserveUseDialog({ rule }: { rule: RecurringRule }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(centsToInput(rule.amount));
  const [date, setDate] = useState(todayISO());
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    setAmount(centsToInput(rule.amount));
    setDate(todayISO());
  }, [open, rule.amount]);

  // El campo muestra pesos enteros: si no lo cambiaste, se usa el valor exacto.
  const typed = parseAmountToCents(amount);
  const parsed = typed !== null && Math.abs(typed - rule.amount) < 100 ? rule.amount : typed;
  const leftover = parsed && parsed > 0 ? rule.amount - parsed : 0;

  function submit() {
    if (!parsed || parsed <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    startTransition(async () => {
      const result = await spendReserve({ id: rule.id, amount: parsed, date });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Gasto registrado");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]">
          <Check className="h-3 w-3" />
          Lo usé
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Usar lo apartado para {rule.name}</DialogTitle>
          <DialogDescription>
            Sale de {rule.account_name ?? "tu cuenta"} y queda en Movimientos.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Field
            label="¿Cuánto salió?"
            hint={
              leftover > 0
                ? `Quedan libres ${formatMoney(leftover)}`
                : `Apartado: ${formatMoney(rule.amount)}`
            }
          >
            <Input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              autoFocus
            />
          </Field>
          <Field label="Fecha">
            <Input
              type="date"
              value={date}
              max={todayISO()}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Guardando…" : <><Save className="h-4 w-4" /> Registrar gasto</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
