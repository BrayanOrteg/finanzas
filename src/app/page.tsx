import Link from "next/link";
import { ArrowRight, ShoppingBag, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { getDashboardData, getPrimaReceipts } from "@/lib/queries";
import { buildProjection, debtsForProjection } from "@/lib/finance/projection";
import { primaYearAmount } from "@/lib/finance/benefits";
import { computeSalary, estimateIncomeTax, TAX_RULES_2026 } from "@/lib/finance/tax";
import { formatMoney } from "@/lib/finance/money";
import { formatDate, monthLabel, nowMonthKey, todayISO } from "@/lib/finance/dates";
import { PageHeader } from "@/components/ui/page-header";
import { MonthPicker } from "@/components/layout/month-picker";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CashflowChart } from "@/components/charts/cashflow-chart";
import { CategoryDonut } from "@/components/charts/category-donut";
import { ProjectionChart } from "@/components/charts/projection-chart";
import { BudgetProgress } from "@/components/dashboard/budget-progress";
import { DebtCard } from "@/components/dashboard/debt-card";
import { FamilyCard } from "@/components/dashboard/family-card";
import { UpcomingList } from "@/components/dashboard/upcoming-list";
import { CapacityCard } from "@/components/dashboard/capacity-card";
import { TaxCard } from "@/components/dashboard/tax-card";
import { Onboarding } from "@/components/dashboard/onboarding";
import { MoneyAvailableDialog } from "@/components/dashboard/money-available-dialog";

function delta(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const params = await searchParams;
  const month =
    params.mes && /^\d{4}-\d{2}$/.test(params.mes) ? params.mes : nowMonthKey();
  const data = getDashboardData(month);

  if (data.accounts.length === 0) {
    return <Onboarding />;
  }

  const averageIncome = data.averages.income || Number(data.settings.monthly_income || 0);
  const liquidAccounts = data.accounts.filter((account) =>
    ["cash", "bank", "savings"].includes(account.type),
  );

  const taxUvt = Number(data.settings.tax_uvt || TAX_RULES_2026.uvt);
  const taxSmmlv = Number(data.settings.tax_smmlv || TAX_RULES_2026.smmlv);
  const salaryConfigured = Number(data.settings.salary_gross || 0) > 0;
  const taxGrossMonthly = salaryConfigured
    ? Number(data.settings.salary_gross)
    : averageIncome;
  const taxAuxiliaries = Number(data.settings.salary_auxiliaries || 0);
  const taxSalary = computeSalary({
    gross: taxGrossMonthly,
    auxiliaries: taxAuxiliaries,
    healthPct: Number(data.settings.salary_health_pct || 4),
    pensionPct: Number(data.settings.salary_pension_pct || 4),
    solidarityPct:
      !data.settings.salary_solidarity_pct || data.settings.salary_solidarity_pct === "auto"
        ? "auto"
        : Number(data.settings.salary_solidarity_pct),
    other: 0,
    smmlv: taxSmmlv,
  });
  // La prima del año entra al ingreso bruto (pago laboral del año que lo recibe).
  const taxPrima = primaYearAmount(
    Number(todayISO().slice(0, 4)),
    { grossMonthly: taxGrossMonthly, startDate: data.settings.job_start_date || null },
    undefined,
    getPrimaReceipts(),
  );
  const taxAnnual =
    (taxGrossMonthly + taxAuxiliaries) * 12 +
    taxPrima +
    Number(data.settings.salary_extra_annual || 0);
  const taxThresholdUvt = Number(
    data.settings.tax_income_uvt || TAX_RULES_2026.incomeThresholdUvt,
  );
  const taxEstimate = estimateIncomeTax({
    grossAnnual: taxAnnual,
    contributionsAnnual:
      (taxSalary.health + taxSalary.pension + taxSalary.solidarity) * 12,
    deductionsAnnual: Number(data.settings.tax_deductions || 0),
    uvt: taxUvt,
  });
  const taxIncomeUvt = taxAnnual / Math.max(1, taxUvt);
  const taxMustDeclare = taxIncomeUvt > taxThresholdUvt;
  const taxNearLimit =
    !taxMustDeclare && taxIncomeUvt / Math.max(1, taxThresholdUvt) >= 0.85;
  // Siempre desde hoy: los saldos son los actuales aunque mires un mes pasado.
  const projection = buildProjection({
    startMonth: nowMonthKey(),
    months: 7,
    liquidBalance: data.liquid,
    monthlyIncomeByMonth: data.planning.monthlyIncomeByMonth ?? [averageIncome],
    monthlyExpenses: data.averages.expenses,
    familyNet: data.family.net,
    incomeGrowthPct: 0,
    expenseGrowthPct: 0,
    extraDebtPayment: 0,
    ...debtsForProjection(data.debt.overview.items, data.debt.overview.unmodeled),
  });
  const projectionEnd = projection[projection.length - 1];
  const savingsDelta = delta(data.summary.savings, data.summary.prevSavings);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={`Resumen de ${monthLabel(month).toLowerCase()}`}
        description="Ingresos, gastos, deudas y proyección en una sola vista."
      >
        <MonthPicker month={month} />
      </PageHeader>

      {data.summary.count === 0 ? (
        <Card className="flex flex-col items-start justify-between gap-3 border-warning/20 bg-warning/5 p-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium">Aún no hay movimientos en {monthLabel(month)}.</p>
            <p className="text-xs text-muted-foreground">
              Registra tu primer ingreso o gasto para activar todas las métricas del mes.
            </p>
          </div>
          <Link href="/movimientos">
            <Button size="sm" variant="outline">
              Ir a movimientos
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </Card>
      ) : null}

      {data.planning.availableNow < 0 ? (
        <Card className="flex flex-col items-start justify-between gap-3 border-negative/25 bg-negative/5 p-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium">
              Antes del próximo pago te faltan {formatMoney(Math.abs(data.planning.availableNow))}.
            </p>
            <p className="text-xs text-muted-foreground">
              Tus obligaciones hasta el {formatDate(data.planning.nextSalaryAfterToday ?? data.planning.today, "d MMM")} superan
              tu saldo líquido. Revisa el calendario para ver qué días se cruzan.
            </p>
          </div>
          <Link href="/calendario">
            <Button size="sm" variant="outline">
              Ver calendario
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Ingresos del mes"
          value={<span className="text-positive">{formatMoney(data.summary.income)}</span>}
          icon={TrendingUp}
          accent="positive"
          delta={delta(data.summary.income, data.summary.prevIncome)}
          deltaLabel="vs mes anterior"
        />
        <StatCard
          label="Gastos del mes"
          value={<span className="text-negative">{formatMoney(data.summary.expenses)}</span>}
          icon={TrendingDown}
          accent="negative"
          goodWhen="down"
          delta={delta(data.summary.expenses, data.summary.prevExpenses)}
          deltaLabel="vs mes anterior"
          hint={
            data.summary.cardExpenses > 0 ? (
              <span className="min-w-0 truncate">
                + {formatMoney(data.summary.cardExpenses)} con tarjeta (van a tu deuda)
              </span>
            ) : null
          }
        />
        <StatCard
          label="Flujo del mes"
          value={
            <span className={data.summary.savings >= 0 ? "text-positive" : "text-negative"}>
              {formatMoney(data.summary.savings, { signed: true })}
            </span>
          }
          icon={Wallet}
          accent={data.summary.savings >= 0 ? "positive" : "negative"}
          delta={savingsDelta}
          deltaLabel="vs mes anterior"
          hint={
            <span className="truncate">
              {data.summary.income > 0
                ? `${((data.summary.savings / data.summary.income) * 100).toFixed(0)}% de ahorro`
                : "Sin ingresos registrados"}
            </span>
          }
        />
        <StatCard
          label="Dinero disponible"
          value={formatMoney(data.liquid)}
          icon={Wallet}
          accent="info"
          hint={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="truncate">
                {data.planning.nextSalaryAfterToday
                  ? `Libre hasta el ${formatDate(data.planning.nextSalaryAfterToday, "d MMM")}: ${formatMoney(data.planning.availableNow)}`
                  : `${data.accounts.filter((account) => account.type !== "credit_card" && account.type !== "loan").length} cuentas líquidas`}
              </span>
              <MoneyAvailableDialog
                accounts={liquidAccounts}
                pendingEvents={data.planning.pendingEvents}
                availableNow={data.planning.availableNow}
                nextSalary={data.planning.nextSalaryAfterToday}
                trigger={
                  <button
                    type="button"
                    className="shrink-0 underline decoration-dotted underline-offset-2 transition-colors hover:text-foreground"
                  >
                    ver desglose
                  </button>
                }
              />
            </span>
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>Flujo de caja</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Ingresos, gastos y ahorro de los últimos 6 meses
              </p>
            </div>
            <Badge tone="muted">6 meses</Badge>
          </CardHeader>
          <CardContent>
            <CashflowChart data={data.cashflow} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Gastos por categoría</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
            Distribución del mes actual, incluyendo lo comprado con tarjeta
          </p>
          </CardHeader>
          <CardContent>
            <CategoryDonut data={data.categories} />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BudgetProgress
            budgets={data.budgets}
            budgeted={data.budgetTotals.budgeted}
            spent={data.budgetTotals.spent}
          />
        </div>
        <DebtCard
          items={data.debt.overview.items}
          totalBalance={data.debt.totalBalance}
          myTotal={data.debt.overview.myTotal}
          thirdPartyPrincipalTotal={data.debt.overview.thirdPartyPrincipalTotal}
          unmodeledOtherTotal={data.debt.overview.unmodeledOtherTotal}
          totalPayment={data.debt.totalPayment}
          totalPaymentMine={data.debt.totalPaymentMine}
          nextPayoff={data.debt.nextPayoff}
          totalFromAccounts={data.debt.overview.totalFromAccounts}
          totalFromDebts={data.debt.overview.totalFromDebts}
        />
      </div>

      <TaxCard
        configured={salaryConfigured}
        annualIncome={taxAnnual}
        incomeUvt={taxIncomeUvt}
        thresholdUvt={taxThresholdUvt}
        estimatedTax={taxEstimate.tax}
        mustDeclare={taxMustDeclare}
        nearLimit={taxNearLimit}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between">
            <div>
              <CardTitle>Proyección a 6 meses</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Saldo líquido estimado si mantienes tu ritmo actual
              </p>
            </div>
            <Badge tone="positive">
              {projectionEnd ? formatMoney(projectionEnd.liquid) : "—"}
            </Badge>
          </CardHeader>
          <CardContent>
            <ProjectionChart data={projection} height={200} />
            <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Proyección base · sin cambios de ingreso ni gasto</span>
              <Link href="/proyeccion" className="text-primary">
                Ajustar escenario →
              </Link>
            </div>
          </CardContent>
        </Card>

        <CapacityCard
          netIncome={averageIncome}
          existingInstallments={data.debt.totalPayment}
          dtiLimit={Number(data.settings.dti_limit || 30)}
          totalDebtBalance={data.debt.totalBalance}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <FamilyCard
          theyOweMe={data.family.theyOweMeTotal}
          iOweThem={data.family.iOweThem}
          net={data.family.net}
          members={data.family.members.length}
        />
        <div className="lg:col-span-2">
          <UpcomingList
            events={data.upcomingEvents}
            nextSalaryDate={data.planning.nextSalaryDate}
            salaryPaused={data.planning.salaryPaused}
            daysToSalary={data.planning.daysToSalary}
          />
        </div>
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-primary" />
              Plan de compras
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Compras que estás evaluando
            </p>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-3">
            <div>
              <p className="text-2xl font-semibold tracking-tight">
                {formatMoney(
                  data.wishlist.reduce((sum, item) => sum + item.amount, 0),
                )}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.wishlist.length === 0
                  ? "Sin compras planeadas"
                  : `${data.wishlist.length} compra${data.wishlist.length === 1 ? "" : "s"} planeada${data.wishlist.length === 1 ? "" : "s"}`}
              </p>
            </div>
            <Link href="/plan">
              <Button variant="outline" size="sm" className="w-full">
                Evaluar una compra
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
