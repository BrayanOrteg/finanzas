"use client";

import { useMemo, useState, useTransition } from "react";
import { Trash2, Undo2 } from "lucide-react";
import type { Account } from "@/lib/types";
import type { PaidHistoryRow } from "@/lib/queries";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { deleteSharePayment, settleSharePaymentToCard } from "@/lib/actions/debt-shares";
import { undoDebtPaymentBatch } from "@/lib/actions/debts";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

function SettleCardDialog({
  sharePaymentId,
  cardName,
  accounts,
}: {
  sharePaymentId: number;
  cardName: string;
  accounts: Account[];
}) {
  const [open, setOpen] = useState(false);
  const [fromAccountId, setFromAccountId] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const liquid = accounts.filter((account) =>
    ["cash", "bank", "savings"].includes(account.type),
  );

  function settle() {
    const id = Number(fromAccountId);
    if (!id) return;
    startTransition(async () => {
      const result = await settleSharePaymentToCard(sharePaymentId, id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Pago a la tarjeta registrado");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-6 px-2 text-[10px]">
          Ya lo pagué
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Pagar la tarjeta</DialogTitle>
          <DialogDescription>
            Registra que ya pasaste esta plata a {cardName}. Elige desde qué cuenta tuya salió.
          </DialogDescription>
        </DialogHeader>
        <Select
          value={fromAccountId}
          onChange={(event) => setFromAccountId(event.target.value)}
        >
          <option value="">Elige la cuenta</option>
          {liquid.map((account) => (
            <option key={account.id} value={String(account.id)}>
              {account.name}
            </option>
          ))}
        </Select>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button onClick={settle} disabled={!fromAccountId || pending}>
            Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PaidHistory({
  history,
  accounts,
}: {
  history: PaidHistoryRow[];
  accounts: Account[];
}) {
  const [filter, setFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const memberNames = useMemo(
    () =>
      Array.from(
        new Set(
          history
            .filter((row) => row.memberName !== null)
            .map((row) => row.memberName as string),
        ),
      ),
    [history],
  );

  const filtered = useMemo(() => {
    if (filter === "all") return history;
    if (filter === "me") return history.filter((row) => row.memberName === null);
    return history.filter((row) => row.memberName === filter);
  }, [history, filter]);

  if (history.length === 0) return null;

  const total = filtered.reduce((sum, row) => sum + row.amount, 0);
  const visible = showAll ? filtered : filtered.slice(0, 8);

  function handleDelete(row: PaidHistoryRow) {
    if (row.sharePaymentId) {
      if (
        !window.confirm(
          "¿Eliminar este abono? También se borran los movimientos que creó.",
        )
      ) {
        return;
      }
      startTransition(async () => {
        const result = await deleteSharePayment(row.sharePaymentId as number);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success("Abono eliminado");
        router.refresh();
      });
    } else if (row.batchId) {
      if (
        !window.confirm(
          "¿Deshacer el pago completo de ese corte? Se quitan todas sus cuotas y el movimiento que se registró.",
        )
      ) {
        return;
      }
      startTransition(async () => {
        const result = await undoDebtPaymentBatch(row.batchId as number);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        toast.success("Pago deshecho");
        router.refresh();
      });
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-4">
      <div>
        <p className="text-sm font-semibold">Historial de pagos</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          Cuotas y abonos ya registrados, tuyos y de cada persona.
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Select
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="w-48"
        >
          <option value="all">Todos</option>
          <option value="me">Yo</option>
          {memberNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        <span className="tabular text-[11px] font-medium">{formatMoney(total)}</span>
      </div>

      <div className="mt-3 flex flex-col divide-y divide-border/60">
        {visible.map((row) => (
          <div
            key={row.key}
            className="flex items-start justify-between gap-3 py-2 text-[11px]"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="tabular shrink-0 text-muted-foreground">
                  {formatDate(row.date, "d MMM yy")}
                </span>
                <span className="min-w-0 truncate">
                  <span className="font-medium">{row.memberName ?? "Yo"}</span>
                  <span className="text-muted-foreground"> · </span>
                  {row.debtName}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                {row.detail}
                {row.dueDate
                  ? ` · cuota del ${formatDate(row.dueDate, "d MMM yy")}`
                  : " · abono libre"}
              </p>
              {row.awaitingCard ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone="warning">Falta pagar {row.awaitingCard}</Badge>
                  <SettleCardDialog
                    sharePaymentId={row.sharePaymentId as number}
                    cardName={row.awaitingCard}
                    accounts={accounts}
                  />
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="tabular font-medium">{formatMoney(row.amount)}</span>
              <div className="flex items-center gap-1">
                {row.advance ? <Badge tone="info">Adelantada</Badge> : null}
                {row.sharePaymentId || row.batchId ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 shrink-0 p-0"
                    aria-label={
                      row.sharePaymentId
                        ? "Eliminar este abono"
                        : "Deshacer el pago de ese corte"
                    }
                    disabled={pending}
                    onClick={() => handleDelete(row)}
                  >
                    {row.sharePaymentId ? (
                      <Trash2 className="h-3.5 w-3.5" />
                    ) : (
                      <Undo2 className="h-3.5 w-3.5" />
                    )}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ))}
      </div>

      {filtered.length > 8 ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 h-7 text-[10px]"
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? "Ver menos" : `Ver todo (${filtered.length})`}
        </Button>
      ) : null}
    </div>
  );
}
