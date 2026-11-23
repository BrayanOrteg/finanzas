"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save, Wallet } from "lucide-react";
import { toast } from "sonner";
import type { Account, Category, FamilyMember, Transaction, TransactionType } from "@/lib/types";
import { saveTransaction } from "@/lib/actions/transactions";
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
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { CategoryIcon } from "@/components/ui/category-icon";

type Props = {
  accounts: Account[];
  categories: Category[];
  familyMembers: FamilyMember[];
  initial?: Transaction | null;
  trigger?: React.ReactNode;
  defaultType?: TransactionType;
  defaultDate?: string;
};

export function TransactionDialog({
  accounts,
  categories,
  familyMembers,
  initial,
  trigger,
  defaultType = "expense",
  defaultDate,
}: Props) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<TransactionType>(initial?.type ?? defaultType);
  const [amount, setAmount] = useState(initial ? centsToInput(initial.amount) : "");
  const [date, setDate] = useState(initial?.date ?? defaultDate ?? todayISO());
  const [accountId, setAccountId] = useState<number | "">(initial?.account_id ?? accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState<number | "">(
    initial?.to_account_id ?? accounts.find((account) => account.id !== accounts[0]?.id)?.id ?? "",
  );
  const [categoryId, setCategoryId] = useState<number | "">(initial?.category_id ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [scope, setScope] = useState<"personal" | "family">(initial?.scope ?? "personal");
  const [familyMemberId, setFamilyMemberId] = useState<number | "">(
    initial?.family_member_id ?? "",
  );
  const [counted, setCounted] = useState(initial ? Boolean(initial.counted ?? 1) : true);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const filteredCategories = useMemo(
    () => categories.filter((category) => category.kind === type),
    [categories, type],
  );

  const parsedAmount = parseAmountToCents(amount);
  const selectedAccount = accounts.find((account) => account.id === Number(accountId));
  // Firma estable: no depender de la identidad del array de cuentas.
  const accountsSignature = accounts.map((account) => account.id).join(",");

  useEffect(() => {
    if (!open) return;
    setType(initial?.type ?? defaultType);
    setAmount(initial ? centsToInput(initial.amount) : "");
    setDate(initial?.date ?? defaultDate ?? todayISO());
    setAccountId(initial?.account_id ?? accounts[0]?.id ?? "");
    setToAccountId(
      initial?.to_account_id ??
        accounts.find((account) => account.id !== (initial?.account_id ?? accounts[0]?.id))?.id ??
        "",
    );
    setCategoryId(initial?.category_id ?? "");
    setDescription(initial?.description ?? "");
    setNotes(initial?.notes ?? "");
    setScope(initial?.scope ?? "personal");
    setFamilyMemberId(initial?.family_member_id ?? "");
    setCounted(initial ? Boolean(initial.counted ?? 1) : true);
  }, [open, initial, defaultType, defaultDate, accountsSignature]);

  function changeType(next: TransactionType) {
    setType(next);
    if (next === "transfer") {
      setCategoryId("");
    } else {
      const first = categories.find((category) => category.kind === next);
      setCategoryId(first?.id ?? "");
    }
  }

  function submit() {
    if (accounts.length === 0) {
      toast.error("Primero crea una cuenta en Ajustes");
      return;
    }
    if (!parsedAmount || parsedAmount <= 0) {
      toast.error("Escribe un monto válido");
      return;
    }
    if (!accountId) {
      toast.error("Selecciona una cuenta");
      return;
    }
    if (type === "transfer" && (!toAccountId || toAccountId === accountId)) {
      toast.error("Selecciona una cuenta destino distinta");
      return;
    }

    startTransition(async () => {
      const result = await saveTransaction({
        id: initial?.id,
        date,
        type,
        amount: parsedAmount,
        accountId: Number(accountId),
        toAccountId: type === "transfer" ? Number(toAccountId) : null,
        categoryId: type === "transfer" ? null : categoryId ? Number(categoryId) : null,
        familyMemberId: scope === "family" && familyMemberId ? Number(familyMemberId) : null,
        scope,
        counted: type === "transfer" ? true : counted,
        description,
        notes: notes || null,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success(initial ? "Movimiento actualizado" : "Movimiento registrado");
      setOpen(false);
      router.refresh();
    });
  }

  const typeLabel = type === "income" ? "Ingreso" : type === "expense" ? "Gasto" : "Transferencia";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <Plus className="h-4 w-4" />
            Nuevo movimiento
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? "Editar movimiento" : "Nuevo movimiento"}</DialogTitle>
          <DialogDescription>
            {type === "transfer"
              ? "Mueve dinero entre tus cuentas sin afectar tus ingresos ni gastos."
              : "Registra un ingreso o gasto y mantén tu mes al día."}
          </DialogDescription>
        </DialogHeader>

        {accounts.length === 0 ? (
          <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning">
            Todavía no tienes cuentas. Ve a <strong>Ajustes → Cuentas</strong> y crea la primera
            (efectivo, banco, tarjeta o crédito).
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Segmented
              value={type}
              onChange={changeType}
              options={[
                { value: "expense", label: "Gasto", tone: "negative" },
                { value: "income", label: "Ingreso", tone: "positive" },
                { value: "transfer", label: "Transferencia", tone: "info" },
              ]}
            />

            <div className="rounded-2xl border border-border bg-background/40 p-4">
              <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Monto en pesos
              </label>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl text-muted-foreground">$</span>
                <input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="decimal"
                  autoFocus
                  placeholder="0"
                  className="tabular w-full bg-transparent text-3xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/30"
                />
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {parsedAmount && parsedAmount > 0
                  ? formatMoney(parsedAmount)
                  : "Puedes escribir 250.000 o 250000"}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Fecha">
                <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              </Field>
              <Field label={type === "transfer" ? "Cuenta origen" : "Cuenta"}>
                <Select
                  value={accountId}
                  onChange={(event) => setAccountId(Number(event.target.value))}
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            {type === "transfer" ? (
              <Field label="Cuenta destino">
                <Select
                  value={toAccountId}
                  onChange={(event) => setToAccountId(Number(event.target.value))}
                >
                  <option value="">Selecciona…</option>
                  {accounts
                    .filter((account) => account.id !== accountId)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                </Select>
              </Field>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Categoría">
                  <Select
                    value={categoryId}
                    onChange={(event) => setCategoryId(Number(event.target.value))}
                  >
                    <option value="">Sin categoría</option>
                    {filteredCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Descripción">
                  <Input
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Ej. Mercado de la semana"
                    maxLength={200}
                  />
                </Field>
              </div>
            )}

            <div className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-muted-foreground">
                  Saldo actual de {selectedAccount?.name ?? "la cuenta"}
                </span>
                <span
                  className={cn(
                    "tabular font-medium",
                    (selectedAccount?.balance ?? 0) < 0 ? "text-negative" : "",
                  )}
                >
                  {formatMoney(selectedAccount?.balance ?? 0)}
                </span>
              </div>
              {type === "transfer" ? (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Una transferencia mueve plata entre dos cuentas a la vez, así que siempre
                  afecta ambos saldos. Para registrar un pago a la tarjeta que ya está dentro
                  del saldo de corte, usa un gasto en la tarjeta con esta casilla.
                </p>
              ) : (
                <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-relaxed text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={!counted}
                    onChange={(event) => setCounted(!event.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--primary)]"
                  />
                  <span>
                    <span className="font-medium text-foreground">
                      No afecta el saldo de la cuenta
                    </span>
                    <br />
                    Para compras o pagos que ya están dentro del saldo de corte: quedan en el
                    historial, pero no se descuentan otra vez.
                  </span>
                </label>
              )}
            </div>

            {type !== "transfer" ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Ámbito">
                  <Select
                    value={scope}
                    onChange={(event) => setScope(event.target.value as "personal" | "family")}
                  >
                    <option value="personal">Personal</option>
                    <option value="family">Familia</option>
                  </Select>
                </Field>
                {scope === "family" ? (
                  <Field label="Familiar">
                    <Select
                      value={familyMemberId}
                      onChange={(event) => setFamilyMemberId(Number(event.target.value))}
                    >
                      <option value="">Sin especificar</option>
                      {familyMembers.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : (
                  <Field label="Notas">
                    <Input
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                      placeholder="Opcional"
                    />
                  </Field>
                )}
              </div>
            ) : (
              <Field label="Descripción">
                <Input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Ej. Pago tarjeta de crédito"
                  maxLength={200}
                />
              </Field>
            )}

            {scope === "family" && type !== "transfer" ? (
              <Field label="Notas">
                <Textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Detalle opcional del gasto familiar"
                />
              </Field>
            ) : null}

            <DialogFooter className="mt-1">
              <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
                Cancelar
              </Button>
              <Button onClick={submit} disabled={pending}>
                {pending ? (
                  "Guardando…"
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Guardar {typeLabel.toLowerCase()}
                  </>
                )}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
