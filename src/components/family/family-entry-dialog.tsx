"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save } from "lucide-react";
import { toast } from "sonner";
import type { Account, FamilyEntry, FamilyMember } from "@/lib/types";
import { saveFamilyEntry } from "@/lib/actions/family";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { todayISO } from "@/lib/finance/dates";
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

export function FamilyEntryDialog({
  members,
  accounts = [],
  initial,
  defaultMemberId,
  trigger,
}: {
  members: FamilyMember[];
  accounts?: Account[];
  initial?: FamilyEntry | null;
  defaultMemberId?: number;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [memberId, setMemberId] = useState<number | "">(
    initial?.member_id ?? defaultMemberId ?? members[0]?.id ?? "",
  );
  const [direction, setDirection] = useState<"they_owe_me" | "i_owe_them">(
    initial?.direction ?? "they_owe_me",
  );
  const [amount, setAmount] = useState(initial ? centsToInput(initial.amount) : "");
  const [date, setDate] = useState(initial?.date ?? todayISO());
  const [dueDate, setDueDate] = useState(initial?.due_date ?? "");
  const [accountId, setAccountId] = useState<number | "">(initial?.account_id ?? "");
  const [countedInAccount, setCountedInAccount] = useState(
    initial ? Boolean(initial.counted_in_account ?? 0) : true,
  );
  const [description, setDescription] = useState(initial?.description ?? "");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const membersSignature = members.map((member) => member.id).join(",");

  useEffect(() => {
    if (!open) return;
    setMemberId(initial?.member_id ?? defaultMemberId ?? members[0]?.id ?? "");
    setDirection(initial?.direction ?? "they_owe_me");
    setAmount(initial ? centsToInput(initial.amount) : "");
    setDate(initial?.date ?? todayISO());
    setDueDate(initial?.due_date ?? "");
    setAccountId(initial?.account_id ?? "");
    setCountedInAccount(initial ? Boolean(initial.counted_in_account ?? 0) : true);
    setDescription(initial?.description ?? "");
  }, [open, initial, defaultMemberId, membersSignature]);

  const parsed = parseAmountToCents(amount);
  const selectedAccount = accounts.find((account) => account.id === Number(accountId));

  function submit() {
    if (!memberId) {
      toast.error("Selecciona un familiar");
      return;
    }
    if (!parsed || parsed <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    if (!countedInAccount && !accountId) {
      toast.error("Selecciona la cuenta donde se registra el movimiento");
      return;
    }
    startTransition(async () => {
      const result = await saveFamilyEntry({
        id: initial?.id,
        memberId: Number(memberId),
        direction,
        amount: parsed,
        date,
        dueDate: dueDate || null,
        accountId: accountId ? Number(accountId) : null,
        countedInAccount,
        description,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(initial ? "Registro actualizado" : "Registro agregado");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <Plus className="h-4 w-4" />
            Nuevo registro
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? "Editar registro familiar" : "Nuevo registro familiar"}</DialogTitle>
          <DialogDescription>
            Registra un préstamo, una deuda o un gasto compartido con alguien de tu familia.
          </DialogDescription>
        </DialogHeader>

        {members.length === 0 ? (
          <div className="rounded-xl border border-warning/25 bg-warning/10 p-3 text-xs text-warning">
            Primero agrega un familiar para poder registrar movimientos.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Familiar">
                <Select
                  value={memberId}
                  onChange={(event) => setMemberId(Number(event.target.value))}
                >
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Dirección">
                <Select
                  value={direction}
                  onChange={(event) =>
                    setDirection(event.target.value as "they_owe_me" | "i_owe_them")
                  }
                >
                  <option value="they_owe_me">Me deben</option>
                  <option value="i_owe_them">Yo debo</option>
                </Select>
              </Field>
            </div>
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
              <p className="-mt-1 text-[11px] text-muted-foreground">{formatMoney(parsed)}</p>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Fecha límite (opcional)">
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </Field>
              <Field label="Descripción">
                <Input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Ej. Préstamo para el arreglo"
                  maxLength={200}
                />
              </Field>
            </div>

            {accounts.length > 0 ? (
              <div className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3">
                <Field
                  label="Cuenta donde se mueve la plata"
                  hint={
                    selectedAccount
                      ? `Saldo actual: ${formatMoney(selectedAccount.balance)}`
                      : "Opcional. Sirve para no registrar el mismo movimiento dos veces."
                  }
                >
                  <Select
                    value={accountId}
                    onChange={(event) => setAccountId(Number(event.target.value))}
                  >
                    <option value="">Sin vincular</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} · {formatMoney(account.balance)}
                      </option>
                    ))}
                  </Select>
                </Field>

                <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={countedInAccount}
                    onChange={(event) => setCountedInAccount(event.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
                  />
                  <span>
                    <span className="font-medium text-foreground">
                      El movimiento ya está registrado en la cuenta
                    </span>
                    <br />
                    {countedInAccount
                      ? "La app no crea nada: solo deja anotada la deuda familiar. El movimiento ya lo registraste tú."
                      : "La app registra el movimiento en la cuenta y lo vincula a esta deuda, para que no lo vuelvas a crear."}
                  </span>
                </label>

                {!countedInAccount && !accountId ? (
                  <p className="text-[11px] text-warning">
                    Elige una cuenta para que la app pueda registrar el movimiento.
                  </p>
                ) : null}
              </div>
            ) : null}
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
