import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { getAccounts, getCategories, getFamilyMemberRefs, getRecurringRules, getSetting, getTransactions } from "@/lib/queries";
import { nowMonthKey } from "@/lib/finance/dates";
import { ADOPTION_NOTICE_KEY, parseIds } from "@/lib/salary-rules";
import { formatMoney } from "@/lib/finance/money";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { TransactionFilters } from "@/components/transactions/transaction-filters";
import { TransactionsTable } from "@/components/transactions/transactions-table";
import { TransactionDialog } from "@/components/transactions/transaction-dialog";
import { CsvImportDialog } from "@/components/transactions/csv-import-dialog";
import { RecurringSection } from "@/components/transactions/recurring-section";

const PAGE_SIZE = 40;

export default async function MovementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const month =
    typeof params.mes === "string" && /^\d{4}-\d{2}$/.test(params.mes)
      ? params.mes
      : nowMonthKey();
  const page = Math.max(1, Number(typeof params.pagina === "string" ? params.pagina : 1) || 1);
  const typeValue = typeof params.tipo === "string" ? params.tipo : "";
  const type = ["income", "expense", "transfer"].includes(typeValue)
    ? (typeValue as "income" | "expense" | "transfer")
    : undefined;
  const scopeValue = typeof params.ambito === "string" ? params.ambito : "";
  const scope = ["personal", "family"].includes(scopeValue)
    ? (scopeValue as "personal" | "family")
    : undefined;

  const accounts = getAccounts();
  const categories = getCategories();
  const familyMembers = getFamilyMemberRefs();
  const recurring = getRecurringRules();

  const { items, total, totals } = getTransactions({
    month,
    type,
    accountId: typeof params.cuenta === "string" ? Number(params.cuenta) || undefined : undefined,
    categoryId:
      typeof params.categoria === "string" ? Number(params.categoria) || undefined : undefined,
    scope,
    search: typeof params.q === "string" ? params.q : undefined,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function pageHref(target: number): string {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === "string" && value) next.set(key, value);
    }
    next.set("pagina", String(target));
    return `/movimientos?${next.toString()}`;
  }

  if (page > totalPages) {
    redirect(pageHref(totalPages));
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Movimientos"
        description="Registra, importa y revisa cada peso que entra y sale."
      >
        <CsvImportDialog accounts={accounts} categories={categories} />
        <TransactionDialog
          accounts={accounts}
          categories={categories}
          familyMembers={familyMembers}
          trigger={
            <Button size="sm">
              <Plus className="h-4 w-4" />
              Nuevo movimiento
            </Button>
          }
        />
      </PageHeader>

      {accounts.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="Primero crea una cuenta"
          description="Necesitas al menos una cuenta (efectivo, banco, tarjeta o crédito) para registrar movimientos."
          action={
            <Link href="/ajustes">
              <Button size="sm">Ir a Ajustes → Cuentas</Button>
            </Link>
          }
        />
      ) : (
        <>
          <TransactionFilters month={month} accounts={accounts} categories={categories} />

          <Card className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x">
            <div className="p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Ingresos</p>
              <p className="tabular mt-0.5 text-sm font-semibold text-positive">
                {formatMoney(totals.income)}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Gastos</p>
              <p className="tabular mt-0.5 text-sm font-semibold text-negative">
                {formatMoney(totals.expense)}
              </p>
            </div>
            <div className="border-t border-border p-3 sm:border-t-0">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Neto</p>
              <p
                className={`tabular mt-0.5 text-sm font-semibold ${
                  totals.net >= 0 ? "text-positive" : "text-negative"
                }`}
              >
                {formatMoney(totals.net, { signed: true })}
              </p>
            </div>
            <div className="border-t border-border p-3 sm:border-t-0">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Movimientos
              </p>
              <p className="tabular mt-0.5 text-sm font-semibold">{total}</p>
            </div>
          </Card>

          {items.length === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title="Sin movimientos con estos filtros"
              description="Cambia el mes o limpia los filtros. También puedes importar tu extracto bancario en CSV."
              action={
                <TransactionDialog
                  accounts={accounts}
                  categories={categories}
                  familyMembers={familyMembers}
                  trigger={<Button size="sm">Registrar el primero</Button>}
                />
              }
            />
          ) : (
            <>
              <TransactionsTable
                transactions={items}
                accounts={accounts}
                categories={categories}
                familyMembers={familyMembers}
              />

              {totalPages > 1 ? (
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    Página {page} de {totalPages} · {total} movimientos
                  </span>
                  <div className="flex items-center gap-1">
                    {page > 1 ? (
                      <Link href={pageHref(page - 1)}>
                        <Button variant="outline" size="sm">
                          <ChevronLeft className="h-3.5 w-3.5" />
                          Anterior
                        </Button>
                      </Link>
                    ) : null}
                    {page < totalPages ? (
                      <Link href={pageHref(page + 1)}>
                        <Button variant="outline" size="sm">
                          Siguiente
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </>
          )}

          <RecurringSection
            rules={recurring}
            accounts={accounts}
            categories={categories}
            pausedDuplicates={parseIds(getSetting(ADOPTION_NOTICE_KEY))}
          />
        </>
      )}
    </div>
  );
}
