"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save, Users } from "lucide-react";
import { toast } from "sonner";
import type { Account, DebtShare, FamilyMember } from "@/lib/types";
import { setAccountShares } from "@/lib/actions/debt-shares";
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

type Row = { memberId: number | ""; value: string };

export function AccountSharesDialog({
  account,
  members,
  shares,
  trigger,
}: {
  account: Account;
  members: FamilyMember[];
  shares: DebtShare[];
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function initialRows(): Row[] {
    return shares
      .filter((share) => share.account_id === account.id)
      .map((share) => ({
        memberId: share.member_id,
        value: centsToInput(share.share_amount ?? 0),
      }));
  }

  const sharesSignature = shares
    .filter((share) => share.account_id === account.id)
    .map((share) => `${share.member_id}:${share.share_amount ?? 0}`)
    .join("|");

  useEffect(() => {
    if (!open) return;
    setRows(initialRows());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sharesSignature, account.id]);

  const assigned = rows.reduce(
    (sum, row) => sum + (parseAmountToCents(row.value) ?? 0),
    0,
  );
  const balance = Math.abs(account.balance);
  const mine = Math.max(0, balance - assigned);

  function submit() {
    const payload = rows
      .filter((row) => row.memberId)
      .map((row) => ({
        memberId: Number(row.memberId),
        amount: parseAmountToCents(row.value) ?? 0,
      }))
      .filter((row) => row.amount > 0);

    // Si se quita a una persona con abonos, se borrarán esos abonos.
    const removedWithPayments = shares.filter(
      (share) =>
        share.account_id === account.id &&
        (share.payments?.length ?? 0) > 0 &&
        !rows.some((row) => row.memberId === share.member_id),
    );
    if (removedWithPayments.length > 0) {
      const total = removedWithPayments.reduce((sum, share) => sum + (share.paid ?? 0), 0);
      const names = removedWithPayments
        .map((share) => share.member_name ?? "esta persona")
        .join(", ");
      if (
        !window.confirm(
          `Vas a quitar a ${names}. Se borrarán sus abonos por ${formatMoney(
            total,
          )} y los movimientos que creó la app (la cuenta volverá al saldo anterior). ¿Continuar?`,
        )
      ) {
        return;
      }
    }

    startTransition(async () => {
      const result = await setAccountShares(account.id, payload);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Partes guardadas");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="ghost" size="sm" className="h-7 text-[10px]">
            <Users className="h-3 w-3" />
            Compartir
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Partes de otras personas</DialogTitle>
          <DialogDescription>
            {account.name} debe {formatMoney(balance)}. Asigna la parte que le corresponde a
            cada persona; el saldo del banco no cambia.
          </DialogDescription>
        </DialogHeader>

        {members.length === 0 ? (
          <div className="rounded-xl border border-warning/25 bg-warning/10 p-3 text-xs text-warning">
            Primero agrega un familiar en la sección Familia.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {rows.map((row, index) => (
              <div key={index} className="flex items-end gap-2">
                <div className="flex-1">
                  <Field label={index === 0 ? "Persona" : ""}>
                    <Select
                      value={row.memberId}
                      onChange={(event) =>
                        setRows((current) =>
                          current.map((item, i) =>
                            i === index
                              ? { ...item, memberId: Number(event.target.value) }
                              : item,
                          ),
                        )
                      }
                    >
                      <option value="">Persona…</option>
                      {members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="w-36">
                  <Field label={index === 0 ? "Debe" : ""}>
                    <Input
                      value={row.value}
                      onChange={(event) =>
                        setRows((current) =>
                          current.map((item, i) =>
                            i === index ? { ...item, value: event.target.value } : item,
                          ),
                        )
                      }
                      inputMode="decimal"
                      placeholder="0"
                    />
                  </Field>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-muted-foreground hover:text-negative"
                  onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  aria-label="Quitar"
                >
                  ×
                </Button>
              </div>
            ))}

            <Button
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => setRows((current) => [...current, { memberId: "", value: "" }])}
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar persona
            </Button>

            <div className="rounded-xl border border-border bg-background/40 p-3 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Parte de otras personas</span>
                <span className="tabular font-medium">{formatMoney(assigned)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-muted-foreground">Tu parte</span>
                <span className="tabular font-medium text-primary">{formatMoney(mine)}</span>
              </div>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending || members.length === 0}>
            {pending ? "Guardando…" : <><Save className="h-4 w-4" /> Guardar</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
