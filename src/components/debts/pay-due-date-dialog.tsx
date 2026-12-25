"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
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

/** Una fila del corte: lo que falta de tu parte y de la cuota completa. */
export type PayableRow = {
  name: string;
  mine: number;
  /** Lo que falta de la cuota completa en el banco, ya sin lo que se pagó. */
  total: number;
  dest: string | null;
};

/**
 * Confirma un corte. Dos formas de pagarlo:
 * - "Mi parte": sale de tu bolsillo solo tu fracción; las partes ajenas siguen
 *   apareciendo como deuda de cada persona.
 * - "Todo el corte": adelantas también la parte ajena; baja la tarjeta, pero
 *   cada persona te la sigue debiendo.
 */
export function PayDueDateDialog({
  dueDate,
  rows,
  accounts,
}: {
  dueDate: string;
  rows: PayableRow[];
  accounts: Account[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const liquid = accounts.filter((account) =>
    ["cash", "bank", "savings"].includes(account.type),
  );
  const mineTotal = rows.reduce((sum, row) => sum + row.mine, 0);
  const allTotal = rows.reduce((sum, row) => sum + row.total, 0);
  const hasOthers = allTotal > mineTotal;
  const [accountId, setAccountId] = useState<number | "">(
    liquid.find((account) => account.balance >= mineTotal)?.id ?? liquid[0]?.id ?? "",
  );
  const selectedAccount = liquid.find((account) => account.id === accountId);
  const destinations = [...new Set(rows.map((row) => row.dest).filter(Boolean))];

  function submit(mode: "mine" | "all") {
    if (!accountId) {
      toast.error("Elige la cuenta de donde sale el pago");
      return;
    }
    startTransition(async () => {
      const result = await payDebtDueDate({
        dueDate,
        fromAccountId: Number(accountId),
        mode,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        `Corte del ${formatDate(dueDate, "d MMM")} pagado: ${result.data?.rows} ${
          result.data?.rows === 1 ? "cuota" : "cuotas"
        } · ${formatMoney(result.data?.total ?? 0)}`,
      );
      router.refresh();
    });
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="h-7 text-[10px]">
          <Check className="h-3 w-3" />
          Pagar corte
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Corte del {formatDate(dueDate, "d MMM yyyy")}</DialogTitle>
          <DialogDescription>
            Elige si pagas solo lo tuyo o todo el corte. Si adelantas la parte de otras
            personas, te la siguen debiendo a ti.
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
                <span className="flex shrink-0 items-baseline gap-2">
                  {row.total > row.mine ? (
                    <span className="tabular text-[10px] text-muted-foreground">
                      {formatMoney(row.total)}
                    </span>
                  ) : null}
                  <span className="tabular">{formatMoney(row.mine)}</span>
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 px-2 py-1.5 font-medium">
              <span>Tuyo{hasOthers ? " · banco" : ""}</span>
              <span className="tabular">
                {hasOthers ? `${formatMoney(mineTotal)} · ${formatMoney(allTotal)}` : formatMoney(mineTotal)}
              </span>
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
            {/* Solo avisa: la app permite sobregiros en otros flujos. */}
            {selectedAccount && selectedAccount.type !== "credit_card" ? (
              mineTotal > selectedAccount.balance ? (
                <p className="text-[11px] text-warning">
                  Tu parte deja la cuenta en {formatMoney(selectedAccount.balance - mineTotal)}.
                  Puedes pagar igual.
                </p>
              ) : hasOthers && allTotal > selectedAccount.balance ? (
                <p className="text-[11px] text-warning">
                  Pagar todo deja la cuenta en {formatMoney(selectedAccount.balance - allTotal)}.
                  Puedes pagar igual.
                </p>
              ) : null
            ) : null}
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
          {hasOthers ? (
            <Button
              variant="ghost"
              onClick={() => submit("all")}
              disabled={pending || !accountId}
            >
              Pagar todo ({formatMoney(allTotal)})
            </Button>
          ) : null}
          <Button onClick={() => submit("mine")} disabled={pending || !accountId}>
            <Check className="h-3.5 w-3.5" />
            Pagar mi parte ({formatMoney(mineTotal)})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
