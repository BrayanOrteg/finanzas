"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Check } from "lucide-react";
import { toast } from "sonner";
import type { Account } from "@/lib/types";
import { payDebtDueDate } from "@/lib/actions/debts";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export type PayableRow = { name: string; mine: number; dest: string | null };

/**
 * Confirma "pagar este corte": marca como pagadas todas las cuotas tuyas que
 * vencen en la fecha y registra el pago (transferencia a la tarjeta o gasto)
 * en la misma transacción. La parte de otras personas NO se paga aquí: se
 * registra con sus abonos, como siempre.
 */
export function PayDueDateDialog({
  dueDate,
  rows,
  total,
  accounts,
}: {
  dueDate: string;
  rows: PayableRow[];
  total: number;
  accounts: Account[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const liquid = accounts.filter((account) =>
    ["cash", "bank", "savings"].includes(account.type),
  );
  const [accountId, setAccountId] = useState<number | "">(
    liquid.find((account) => account.balance >= total)?.id ?? liquid[0]?.id ?? "",
  );
  const destinations = [...new Set(rows.map((row) => row.dest).filter(Boolean))];

  function submit() {
    if (!accountId) {
      toast.error("Elige la cuenta de donde sale el pago");
      return;
    }
    startTransition(async () => {
      const result = await payDebtDueDate({ dueDate, fromAccountId: Number(accountId) });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        `Corte del ${formatDate(dueDate, "d MMM")} pagado: ${result.data?.marked} cuotas · ${formatMoney(
          result.data?.total ?? 0,
        )}`,
      );
      router.refresh();
    });
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="h-7 text-[10px]">
          <Banknote className="h-3 w-3" />
          Pagar este corte
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Pagar el corte del {formatDate(dueDate, "d MMM yyyy")}</DialogTitle>
          <DialogDescription>
            Se marcan como pagadas {rows.length} cuotas tuyas y se registra el pago en un solo
            movimiento. Lo de otras personas no se paga aquí: se registra con sus abonos.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col divide-y divide-border/60 rounded-lg border border-border bg-background/40 p-1 text-[11px]">
            {rows.map((row) => (
              <div
                key={row.name}
                className="flex items-center justify-between gap-2 px-2 py-1.5"
              >
                <span className="min-w-0 truncate text-muted-foreground">
                  {row.name}
                  {row.dest ? null : <span className="text-[9px]"> · aparte</span>}
                </span>
                <span className="tabular shrink-0">{formatMoney(row.mine)}</span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 px-2 py-1.5 font-medium">
              <span>Total tuyo</span>
              <span className="tabular">{formatMoney(total)}</span>
            </div>
          </div>

          <Field label="¿De dónde sale el dinero?">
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
          <p className="-mt-2 text-[10px] leading-relaxed text-muted-foreground">
            {destinations.length === 1
              ? `Se crea una transferencia a ${destinations[0]}.`
              : destinations.length > 1
                ? `Se crea un movimiento por destino (${destinations.join(", ")}).`
                : "Todas las deudas son aparte: se registra un gasto en la categoría Deudas."}
          </p>
        </div>

        <DialogFooter>
          <Button onClick={submit} disabled={pending || !accountId}>
            <Check className="h-3.5 w-3.5" />
            Marcar pagado y registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
