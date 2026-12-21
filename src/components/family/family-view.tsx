"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useTransition } from "react";
import { HandCoins, Pencil, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import type { Account, DebtShare, DeletionImpact, FamilyEntry, FamilyMember, Transaction } from "@/lib/types";
import { deleteFamilyEntry, deleteFamilyMember } from "@/lib/actions/family";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CategoryIcon } from "@/components/ui/category-icon";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FamilyMemberDialog } from "@/components/family/family-member-dialog";
import { FamilyEntryDialog } from "@/components/family/family-entry-dialog";
import { FamilyPaymentDialog } from "@/components/family/family-payment-dialog";
import { SharePayMode } from "@/components/debts/share-pay-mode";
import { SharePaymentDialog } from "@/components/debts/share-payment-dialog";

/** Qué movimientos se van con el borrado y cómo queda tu saldo. */
function impactWarning(impact: DeletionImpact | undefined): string {
  if (!impact || impact.count === 0) return "";
  const moves =
    impact.count === 1
      ? "También se borrará 1 movimiento que creó la app"
      : `También se borrarán ${impact.count} movimientos que creó la app`;
  // Quitar un movimiento hace lo contrario de lo que hizo en la cuenta.
  const change = -impact.total;
  if (change === 0) return `\n\n${moves}. Tu saldo disponible no cambia.`;
  return `\n\n${moves}. Tu saldo disponible ${change > 0 ? "sube" : "baja"} ${formatMoney(Math.abs(change))}.`;
}

export function FamilyView({
  members,
  entries,
  transactions,
  accounts,
  shares = [],
  deletionImpacts,
}: {
  members: FamilyMember[];
  entries: FamilyEntry[];
  transactions: Transaction[];
  accounts: Account[];
  shares?: DebtShare[];
  /** Movimientos que se borran con cada familiar. */
  deletionImpacts: Record<number, DeletionImpact>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  const sharedPending = members.reduce((sum, member) => sum + (member.shared_pending ?? 0), 0);
  const theyOweMe = members.reduce((sum, member) => sum + (member.they_owe_me ?? 0), 0);
  const iOweThem = members.reduce((sum, member) => sum + (member.i_owe_them ?? 0), 0);
  const net = theyOweMe + sharedPending - iOweThem;

  function removeMember(member: FamilyMember) {
    const warning = impactWarning(deletionImpacts[member.id]);
    if (!window.confirm(`¿Eliminar a ${member.name} y todos sus registros?${warning}`)) return;
    setBusy(`member-${member.id}`);
    startTransition(async () => {
      const result = await deleteFamilyMember(member.id);
      setBusy(null);
      if (result.ok) {
        toast.success("Familiar eliminado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function removeEntry(entry: FamilyEntry) {
    const warning = impactWarning({
      count: entry.linked_count ?? 0,
      total: entry.linked_total ?? 0,
    });
    if (!window.confirm(`¿Eliminar este registro familiar?${warning}`)) return;
    setBusy(`entry-${entry.id}`);
    startTransition(async () => {
      const result = await deleteFamilyEntry(entry.id);
      setBusy(null);
      if (result.ok) {
        toast.success("Registro eliminado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-positive/20 bg-positive/5 p-4">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Me deben</p>
          <p className="tabular mt-1 text-xl font-semibold text-positive">
            {formatMoney(theyOweMe + sharedPending)}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {sharedPending > 0
              ? `${formatMoney(theyOweMe)} registros + ${formatMoney(sharedPending)} deudas compartidas`
              : "Dinero a tu favor"}
          </p>
        </div>
        <div className="rounded-2xl border border-negative/20 bg-negative/5 p-4">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Yo debo</p>
          <p className="tabular mt-1 text-xl font-semibold text-negative">{formatMoney(iOweThem)}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">Compromisos con familia</p>
        </div>
        <div className="rounded-2xl border border-border bg-card/70 p-4">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Balance neto</p>
          <p
            className={`tabular mt-1 text-xl font-semibold ${
              net > 0 ? "text-positive" : net < 0 ? "text-negative" : ""
            }`}
          >
            {formatMoney(net, { signed: true })}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {net > 0 ? "A tu favor" : net < 0 ? "Pendiente por pagar" : "Todo en paz"}
          </p>
        </div>
      </div>

      {members.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Tu círculo familiar está vacío"
          description="Agrega familiares para controlar préstamos, deudas y gastos compartidos sin mezclarlos con tus finanzas personales."
          action={
            <div className="flex gap-2">
              <FamilyMemberDialog />
              <FamilyEntryDialog members={members} accounts={accounts} />
            </div>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {members.map((member) => {
              const memberShared = member.shared_pending ?? 0;
              const memberNet =
                (member.they_owe_me ?? 0) + memberShared - (member.i_owe_them ?? 0);
              return (
                <Card key={member.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-warning/10 text-xs font-semibold text-warning">
                        {member.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{member.name}</p>
                        <p className="truncate text-[10px] text-muted-foreground">
                          {member.relationship || "Familiar"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <FamilyMemberDialog
                        initial={member}
                        trigger={
                          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Editar">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-negative"
                        onClick={() => removeMember(member)}
                        disabled={pending && busy === `member-${member.id}`}
                        aria-label="Eliminar"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex items-end justify-between">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Balance
                      </p>
                      <p
                        className={`tabular text-lg font-semibold ${
                          memberNet > 0
                            ? "text-positive"
                            : memberNet < 0
                              ? "text-negative"
                              : ""
                        }`}
                      >
                        {formatMoney(memberNet, { signed: true })}
                      </p>
                    </div>
                    <FamilyEntryDialog
                      members={members}
                      accounts={accounts}
                      defaultMemberId={member.id}
                      trigger={
                        <Button variant="outline" size="sm" className="h-7 text-[10px]">
                          <HandCoins className="h-3 w-3" />
                          Registrar
                        </Button>
                      }
                    />
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-2 text-[10px]">
                    <div className="rounded-lg border border-border bg-background/40 p-2">
                      <p className="text-muted-foreground">Me debe</p>
                      <p className="tabular mt-0.5 font-medium text-positive">
                        {formatMoney((member.they_owe_me ?? 0) + memberShared)}
                      </p>
                      {memberShared > 0 ? (
                        <p className="mt-0.5 text-[9px] text-muted-foreground">
                          {formatMoney(memberShared)} en deudas compartidas
                        </p>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-border bg-background/40 p-2">
                      <p className="text-muted-foreground">Le debo</p>
                      <p className="tabular mt-0.5 font-medium text-negative">
                        {formatMoney(member.i_owe_them ?? 0)}
                      </p>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {shares.length > 0 ? (
            <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle>Deudas compartidas</CardTitle>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Partes de tarjetas o créditos que les corresponden a otras personas.
                  </p>
                </div>
                <Link href="/deudas">
                  <Button variant="ghost" size="sm" className="h-7 text-[10px]">
                    Gestionar en Deudas
                  </Button>
                </Link>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Persona</TableHead>
                        <TableHead>Concepto</TableHead>
                        <TableHead className="text-right">Su parte</TableHead>
                        <TableHead className="text-right">Pagado</TableHead>
                        <TableHead className="text-right">Pendiente</TableHead>
                        <TableHead className="text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shares.map((share) => (
                        <TableRow key={share.id}>
                          <TableCell className="text-[11px]">
                            {share.member_name ?? "—"}
                          </TableCell>
                          <TableCell className="max-w-40 truncate text-[11px] text-muted-foreground">
                            {share.debt_name ?? share.account_name ?? "—"}
                            {share.share_pct != null ? (
                              <span className="ml-1 text-[10px]">
                                ({share.share_pct.toFixed(1)}%)
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="tabular text-right text-[11px]">
                            {formatMoney(share.total ?? 0)}
                          </TableCell>
                          <TableCell className="tabular text-right text-[11px] text-positive">
                            {formatMoney(share.paid ?? 0)}
                          </TableCell>
                          <TableCell className="tabular text-right text-[11px] font-medium">
                            {formatMoney(share.pending ?? 0)}
                            {share.overdue ? (
                              <span className="block text-[10px] font-normal text-warning">
                                vencido {formatMoney(share.overdue)}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right">
                            {share.pending && share.pending > 0 ? (
                              <span className="inline-flex items-center gap-2">
                              <SharePayMode share={share} />
                              <SharePaymentDialog
                                share={share}
                                accounts={accounts}
                              />
                              </span>
                            ) : (
                              <Badge tone="positive" className="px-1.5 py-0 text-[9px]">
                                Al día
                              </Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle>Préstamos y deudas familiares</CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  {entries.length} registros · abonos y saldos pendientes
                </p>
              </div>
              <div className="flex gap-2">
                <FamilyMemberDialog />
                <FamilyEntryDialog members={members} accounts={accounts} />
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {entries.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  Sin registros todavía. Agrega un préstamo o una deuda.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Fecha</TableHead>
                        <TableHead>Familiar</TableHead>
                        <TableHead>Concepto</TableHead>
                        <TableHead>Dirección</TableHead>
                        <TableHead className="text-right">Monto</TableHead>
                        <TableHead className="text-right">Abonado</TableHead>
                        <TableHead className="text-right">Saldo</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {entries.map((entry) => {
                        const pendingAmount = Math.max(0, entry.amount - entry.paid_amount);
                        return (
                          <TableRow key={entry.id}>
                            <TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">
                              {formatDate(entry.date, "d MMM yy")}
                            </TableCell>
                            <TableCell className="text-[11px]">{entry.member_name}</TableCell>
                            <TableCell className="max-w-48 text-[11px]">
                              <p className="truncate">{entry.description || "—"}</p>
                              {entry.account_name ? (
                                <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                  <span className="truncate text-[10px] text-muted-foreground">
                                    {entry.account_name}
                                  </span>
                                  <Badge
                                    tone={entry.counted_in_account ? "muted" : "info"}
                                    className="px-1.5 py-0 text-[9px]"
                                  >
                                    {entry.counted_in_account
                                      ? "Movimiento ya registrado"
                                      : "Movimiento vinculado"}
                                  </Badge>
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <Badge tone={entry.direction === "they_owe_me" ? "positive" : "negative"}>
                                {entry.direction === "they_owe_me" ? "Me debe" : "Le debo"}
                              </Badge>
                            </TableCell>
                            <TableCell className="tabular text-right text-[11px]">
                              {formatMoney(entry.amount)}
                            </TableCell>
                            <TableCell className="tabular text-right text-[11px] text-positive">
                              {formatMoney(entry.paid_amount)}
                            </TableCell>
                            <TableCell className="tabular text-right text-[11px] font-medium">
                              {formatMoney(pendingAmount)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                tone={
                                  entry.status === "settled"
                                    ? "positive"
                                    : entry.status === "partial"
                                      ? "warning"
                                      : "muted"
                                }
                              >
                                {entry.status === "settled"
                                  ? "Saldado"
                                  : entry.status === "partial"
                                    ? "Abonado"
                                    : "Pendiente"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-0.5">
                                {pendingAmount > 0 ? (
                                  <FamilyPaymentDialog entry={entry} accounts={accounts} />
                                ) : null}
                                <FamilyEntryDialog
                                  members={members}
                                  accounts={accounts}
                                  initial={entry}
                                  trigger={
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-7 w-7"
                                      aria-label="Editar"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                  }
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground hover:text-negative"
                                  onClick={() => removeEntry(entry)}
                                  disabled={pending && busy === `entry-${entry.id}`}
                                  aria-label="Eliminar"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Gastos e ingresos compartidos</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Movimientos marcados como familia en Movimientos.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              {transactions.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  No hay movimientos de ámbito familiar. Al registrar un gasto, elige “Familia”.
                </div>
              ) : (
                <div className="divide-y divide-border/60">
                  {transactions.map((transaction) => (
                    <div key={transaction.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-background/50">
                        <CategoryIcon
                          name={transaction.category_icon}
                          color={transaction.category_color}
                          className="h-3.5 w-3.5"
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">
                          {transaction.description || transaction.category_name || "Movimiento"}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {formatDate(transaction.date, "d MMM")} ·{" "}
                          {transaction.family_member_name || "Familia"}
                        </p>
                      </div>
                      <span
                        className={`tabular text-xs font-medium ${
                          transaction.type === "income" ? "text-positive" : "text-negative"
                        }`}
                      >
                        {transaction.type === "income" ? "+" : "−"}
                        {formatMoney(transaction.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
