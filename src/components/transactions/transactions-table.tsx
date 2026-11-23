"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bot, EyeOff, FileUp, HandCoins, Pencil, RefreshCw, Trash2, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import type { Account, Category, FamilyMember, Transaction } from "@/lib/types";
import { deleteTransaction } from "@/lib/actions/transactions";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CategoryIcon } from "@/components/ui/category-icon";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TransactionDialog } from "@/components/transactions/transaction-dialog";

export function TransactionsTable({
  transactions,
  accounts,
  categories,
  familyMembers,
}: {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  familyMembers: FamilyMember[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [deleting, setDeleting] = useState<number | null>(null);

  function handleDelete(transaction: Transaction) {
    if (!window.confirm(`¿Eliminar "${transaction.description || "este movimiento"}"?`)) return;
    setDeleting(transaction.id);
    startTransition(async () => {
      const result = await deleteTransaction(transaction.id);
      setDeleting(null);
      if (result.ok) {
        toast.success("Movimiento eliminado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-24">Fecha</TableHead>
            <TableHead>Descripción</TableHead>
            <TableHead className="hidden md:table-cell">Cuenta</TableHead>
            <TableHead className="hidden lg:table-cell">Ámbito</TableHead>
            <TableHead className="text-right">Monto</TableHead>
            <TableHead className="w-20 text-right">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {transactions.map((transaction) => {
            const isIncome = transaction.type === "income";
            const isTransfer = transaction.type === "transfer";
            const amount = isIncome ? transaction.amount : -transaction.amount;

            return (
              <TableRow key={transaction.id} className="group">
                <TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">
                  {formatDate(transaction.date, "d MMM")}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <span
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-background/50"
                      style={
                        transaction.category_color
                          ? { borderColor: `${transaction.category_color}33` }
                          : undefined
                      }
                    >
                      {isTransfer ? (
                        <ArrowRight className="h-3.5 w-3.5 text-info" />
                      ) : (
                        <CategoryIcon
                          name={transaction.category_icon}
                          color={transaction.category_color}
                          className="h-3.5 w-3.5"
                        />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">
                        {transaction.description || transaction.category_name || "Sin descripción"}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        {transaction.category_name ? (
                          <span className="text-[10px] text-muted-foreground">
                            {transaction.category_name}
                          </span>
                        ) : null}
                        {transaction.source === "csv" ? (
                          <Badge tone="muted" className="gap-0.5 px-1.5 py-0">
                            <FileUp className="h-2.5 w-2.5" /> CSV
                          </Badge>
                        ) : null}
                        {transaction.source === "telegram" ? (
                          <Badge tone="info" className="gap-0.5 px-1.5 py-0">
                            <Bot className="h-2.5 w-2.5" /> Bot
                          </Badge>
                        ) : null}
                        {transaction.source === "recurring" ? (
                          <Badge tone="muted" className="gap-0.5 px-1.5 py-0">
                            <RefreshCw className="h-2.5 w-2.5" /> Auto
                          </Badge>
                        ) : null}
                        {transaction.counted === 0 ? (
                          <Badge tone="warning" className="gap-0.5 px-1.5 py-0">
                            <EyeOff className="h-2.5 w-2.5" /> No afecta saldo
                          </Badge>
                        ) : null}
                        {transaction.origin === "share" ? (
                          <Badge tone="info" className="gap-0.5 px-1.5 py-0">
                            <HandCoins className="h-2.5 w-2.5" /> Abono deuda
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <p className="text-[11px] text-muted-foreground">
                    {transaction.account_name}
                    {isTransfer && transaction.to_account_name
                      ? ` → ${transaction.to_account_name}`
                      : ""}
                  </p>
                </TableCell>
                <TableCell className="hidden lg:table-cell">
                  {transaction.scope === "family" ? (
                    <Badge tone="warning">
                      Familia{transaction.family_member_name ? ` · ${transaction.family_member_name}` : ""}
                    </Badge>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Personal</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <span
                    className={`tabular text-xs font-semibold ${
                      isTransfer ? "text-info" : isIncome ? "text-positive" : "text-negative"
                    }`}
                  >
                    {isTransfer ? "⇄ " : isIncome ? "+" : "−"}
                    {formatMoney(transaction.amount)}
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                    <TransactionDialog
                      accounts={accounts}
                      categories={categories}
                      familyMembers={familyMembers}
                      initial={transaction}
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
                      onClick={() => handleDelete(transaction)}
                      disabled={pending && deleting === transaction.id}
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
  );
}
