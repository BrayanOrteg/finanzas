import { db } from "@/lib/db";
import type {
  Account,
  Budget,
  Category,
  Debt,
  DebtShare,
  DebtSharePayment,
  DeletionImpact,
  FamilyEntry,
  FamilyMember,
  RecurringRule,
  Settings,
  Transaction,
  WishlistItem,
  WishlistStatus,
} from "@/lib/types";
import {
  buildSchedule,
  type AmortizationInput,
  type AmortizationResult,
} from "@/lib/finance/amortization";
import {
  addMonthsToKey,
  advanceRecurring,
  clampDayOfMonth,
  daysUntil,
  monthsBetween,
  isoAddDays,
  lastMonths,
  monthLabel,
  monthRange,
  monthShortLabel,
  nextMonths,
  todayISO,
} from "@/lib/finance/dates";
import {
  buildCalendarEvents,
  buildCalendarTimeline,
  debtUserFraction,
  flowRange,
  nextSalaryDate,
  isPausedOn,
  isSkippedOn,
  recurringOccurrences,
  type CalendarEvent,
  type CashflowEvent,
} from "@/lib/finance/calendar";
import { scheduleInputFor, type CardCycle } from "@/lib/finance/card";
import {
  daysInclusive,
  monthEnd,
  toProjectionEvents,
  type DebtLine,
  type ProjectionEvent,
  type VariableSpending,
} from "@/lib/finance/projection";
import { nextReserveDate, reserveIsOpen } from "@/lib/finance/reserves";
import { wishlistPlanOutflows, type WishlistPlanItem } from "@/lib/finance/wishlist";
import type { ScenarioCard, ScenarioDebt } from "@/lib/finance/scenarios";
import {
  PROJECTION_SETTINGS_KEY,
  parseProjectionSettings,
  type ProjectionSettings,
} from "@/lib/projection-settings";
import {
  openInstallments,
  scheduleObligation,
  shareCharged,
  shareTotal,
  splitDebtBalance,
} from "@/lib/finance/shares";
import {
  cesantiasState,
  primaEventsInRange,
  primaKey,
  primaYearAmount,
  type PrimaReceipts,
  type BenefitsInput,
} from "@/lib/finance/benefits";

type Params = Array<string | number | null>;

// node:sqlite devuelve objetos con prototipo null. React solo puede serializar
// objetos planos hacia Client Components, así que normalizamos en la capa de datos.
function toPlain<T>(row: unknown): T {
  return { ...(row as Record<string, unknown>) } as T;
}

function all<T>(sql: string, params: Params = []): T[] {
  return (db.prepare(sql).all(...params) as unknown as Array<Record<string, unknown>>).map(
    (row) => toPlain<T>(row),
  );
}

function one<T>(sql: string, params: Params = []): T | undefined {
  const row = db.prepare(sql).get(...params) as unknown as
    | Record<string, unknown>
    | undefined;
  return row ? toPlain<T>(row) : undefined;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export function getSettings(): Settings {
  const rows = all<{ key: string; value: string }>("SELECT key, value FROM settings");
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

export function getSetting(key: string, fallback = ""): string {
  const row = one<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
  return row?.value ?? fallback;
}

export function setSetting(key: string, value: string) {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

/**
 * Regla única del gasto que sale de tu bolsillo en un mes. El consumo en tarjeta
 * o crédito se excluye: esa plata ya está en el saldo de la cuenta y se descuenta
 * cada mes como cuota, así que contarla también aquí sería restarla dos veces.
 * Requieren el alias `t` de transactions y el JOIN de cuenta.
 */
const ACCOUNT_JOIN_SQL = `LEFT JOIN accounts ga ON ga.id = t.account_id`;
/**
 * Qué movimientos cuentan como gasto del mes, en el resumen, el donut y los
 * presupuestos. El ámbito (`personal` / `family`) es solo una etiqueta: la plata
 * salió igual, así que no filtra. Los abonos de partes (`origin = 'share'`) no
 * cuentan: ya están en la cuota de la deuda. Limitación: el desembolso de un
 * préstamo registrado como gasto sí cuenta.
 */
const COUNTED_SPENDING_SQL = `t.counted = 1 AND t.origin != 'share'`;
const POCKET_EXPENSES_SQL = `COALESCE(SUM(CASE
        WHEN t.type = 'expense'
             AND (ga.type IS NULL OR ga.type NOT IN ('credit_card','loan'))
        THEN t.amount ELSE 0 END
      ), 0) AS expenses`;

/** $100.000: a partir de aquí una diferencia de saldos merece avisarse. */
const NOISE_FLOOR_CENTS = 10_000_000;

const ACCOUNT_BALANCE_SQL = `
  SELECT a.*,
    a.initial_balance + COALESCE((
      SELECT SUM(
        CASE
          WHEN t.type = 'income' THEN t.amount
          WHEN t.type = 'expense' THEN -t.amount
          WHEN t.type = 'transfer' AND t.account_id = a.id THEN -t.amount
          WHEN t.type = 'transfer' AND t.to_account_id = a.id THEN t.amount
          ELSE 0
        END
      )
      FROM transactions t
      WHERE (t.account_id = a.id OR t.to_account_id = a.id)
        AND t.counted = 1
        -- Solo movimientos ya ocurridos: lo programado a futuro no baja el
        -- saldo de hoy (se verá en el calendario/proyección).
        AND t.date <= date('now', 'localtime')
    ), 0) AS balance
  FROM accounts a
`;

export function getAccounts(includeArchived = false): Account[] {
  return all<Account>(
    `${ACCOUNT_BALANCE_SQL}
     WHERE (? = 1 OR a.archived = 0)
     ORDER BY
       CASE a.type
         WHEN 'cash' THEN 1 WHEN 'bank' THEN 2 WHEN 'savings' THEN 3
         WHEN 'investment' THEN 4 WHEN 'credit_card' THEN 5 WHEN 'loan' THEN 6
       END,
       a.name`,
    [includeArchived ? 1 : 0],
  );
}

export function getLiquidBalance(): number {
  const row = one<{ total: number }>(
    `SELECT COALESCE(SUM(balance), 0) AS total FROM (${ACCOUNT_BALANCE_SQL}
      WHERE a.archived = 0 AND a.type IN ('cash','bank','savings'))`,
  );
  return Number(row?.total ?? 0);
}

/**
 * Patrimonio bruto aproximado: saldos positivos de cuentas que son activos
 * (efectivo, bancos, ahorros, inversiones). No resta deudas: el tope de
 * 4.500 UVT del art. 592 ET se mide sobre el patrimonio bruto.
 */
export function getGrossAssets(): number {
  const row = one<{ total: number }>(
    `SELECT COALESCE(SUM(balance), 0) AS total FROM (${ACCOUNT_BALANCE_SQL}
      WHERE a.archived = 0 AND a.type NOT IN ('credit_card','loan') AND balance > 0)`,
  );
  return Number(row?.total ?? 0);
}

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

export function getCategories(kind?: "income" | "expense", includeArchived = false): Category[] {
  if (kind) {
    return all<Category>(
      "SELECT * FROM categories WHERE kind = ? AND (? = 1 OR archived = 0) ORDER BY name",
      [kind, includeArchived ? 1 : 0],
    );
  }
  return all<Category>(
    "SELECT * FROM categories WHERE (? = 1 OR archived = 0) ORDER BY kind DESC, name",
    [includeArchived ? 1 : 0],
  );
}

/* ------------------------------------------------------------------ */
/* Transactions                                                        */
/* ------------------------------------------------------------------ */

export type TransactionFilters = {
  month?: string;
  type?: "income" | "expense" | "transfer";
  accountId?: number;
  categoryId?: number;
  scope?: "personal" | "family";
  search?: string;
  limit?: number;
  offset?: number;
  /** Solo movimientos que afectan el saldo (excluye los informativos). */
  countedOnly?: boolean;
};

function transactionWhere(filters: TransactionFilters): { sql: string; params: Params } {
  const conditions: string[] = [];
  const params: Params = [];

  if (filters.month) {
    const { start, end } = monthRange(filters.month);
    conditions.push("t.date BETWEEN ? AND ?");
    params.push(start, end);
  }
  if (filters.type) {
    conditions.push("t.type = ?");
    params.push(filters.type);
  }
  if (filters.accountId) {
    conditions.push("(t.account_id = ? OR t.to_account_id = ?)");
    params.push(filters.accountId, filters.accountId);
  }
  if (filters.categoryId) {
    conditions.push("t.category_id = ?");
    params.push(filters.categoryId);
  }
  if (filters.scope) {
    conditions.push("t.scope = ?");
    params.push(filters.scope);
  }
  if (filters.search) {
    conditions.push("(t.description LIKE ? OR t.notes LIKE ?)");
    params.push(`%${filters.search}%`, `%${filters.search}%`);
  }
  if (filters.countedOnly) {
    conditions.push("t.counted = 1 AND t.origin != 'share'");
  }

  return {
    sql: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
    params,
  };
}

export function getTransactions(filters: TransactionFilters = {}): {
  items: Transaction[];
  total: number;
  totals: { income: number; expense: number; net: number };
} {
  const where = transactionWhere(filters);
  const limit = Math.min(filters.limit ?? 100, 500);
  const offset = filters.offset ?? 0;

  const items = all<Transaction>(
    `SELECT t.*,
       a.name AS account_name,
       ta.name AS to_account_name,
       c.name AS category_name,
       c.color AS category_color,
       c.icon AS category_icon,
       fm.name AS family_member_name
     FROM transactions t
     LEFT JOIN accounts a ON a.id = t.account_id
     LEFT JOIN accounts ta ON ta.id = t.to_account_id
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN family_members fm ON fm.id = t.family_member_id
     ${where.sql}
     ORDER BY t.date DESC, t.id DESC
     LIMIT ? OFFSET ?`,
    [...where.params, limit, offset],
  );

  const countRow = one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions t ${where.sql}`,
    where.params,
  );

  const totalsWhere = transactionWhere({ ...filters, countedOnly: true });
  const totalsRow = one<{ income: number; expense: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS income,
       COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS expense
     FROM transactions t ${totalsWhere.sql}`,
    totalsWhere.params,
  );

  const income = Number(totalsRow?.income ?? 0);
  const expense = Number(totalsRow?.expense ?? 0);

  return {
    items,
    total: Number(countRow?.n ?? 0),
    totals: { income, expense, net: income - expense },
  };
}

/* ------------------------------------------------------------------ */
/* Monthly summary & charts                                            */
/* ------------------------------------------------------------------ */

export type MonthSummary = {
  month: string;
  income: number;
  expenses: number;
  /**
   * Compras del mes en tarjetas y créditos: no salieron de tu bolsillo, pero sí
   * suman a tu deuda. Se muestra aparte para que el total cuadre con el desglose
   * por categorías, que sí las cuenta (es tu consumo).
   */
  cardExpenses: number;
  savings: number;
  debtPayments: number;
  familyIn: number;
  familyOut: number;
  count: number;
  prevIncome: number;
  prevExpenses: number;
  prevSavings: number;
};

export function getMonthSummary(month: string): MonthSummary {
  const { start, end } = monthRange(month);
  const row = one<{
    income: number;
    expenses: number;
    card_expenses: number;
    count: number;
    family_in: number;
    family_out: number;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS income,
       ${POCKET_EXPENSES_SQL},
       COALESCE(SUM(CASE WHEN t.type = 'expense' AND ga.type IN ('credit_card','loan')
                         THEN t.amount ELSE 0 END), 0) AS card_expenses,
       COUNT(*) AS count,
       COALESCE(SUM(CASE WHEN t.scope = 'family' AND t.type = 'income' THEN t.amount ELSE 0 END), 0) AS family_in,
       COALESCE(SUM(CASE WHEN t.scope = 'family' AND t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS family_out
     FROM transactions t
     ${ACCOUNT_JOIN_SQL}
     WHERE t.date BETWEEN ? AND ? AND ${COUNTED_SPENDING_SQL}`,
    [start, end],
  );

  const debtRow = one<{ total: number }>(
    `SELECT COALESCE(SUM(t.amount), 0) AS total
     FROM transactions t
     JOIN accounts a ON a.id = t.to_account_id
     WHERE t.type = 'transfer' AND t.date BETWEEN ? AND ? AND t.counted = 1
       AND a.type IN ('credit_card','loan')`,
    [start, end],
  );

  const prevMonth = addMonthsToKey(month, -1);
  const prevRange = monthRange(prevMonth);
  const prevRow = one<{ income: number; expenses: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS income,
       ${POCKET_EXPENSES_SQL}
     FROM transactions t
     ${ACCOUNT_JOIN_SQL}
     WHERE t.date BETWEEN ? AND ? AND t.counted = 1 AND t.origin != 'share'`,
    [prevRange.start, prevRange.end],
  );

  const income = Number(row?.income ?? 0);
  const expenses = Number(row?.expenses ?? 0);
  const prevIncome = Number(prevRow?.income ?? 0);
  const prevExpenses = Number(prevRow?.expenses ?? 0);

  return {
    month,
    income,
    expenses,
    cardExpenses: Number(row?.card_expenses ?? 0),
    savings: income - expenses,
    debtPayments: Number(debtRow?.total ?? 0),
    familyIn: Number(row?.family_in ?? 0),
    familyOut: Number(row?.family_out ?? 0),
    count: Number(row?.count ?? 0),
    prevIncome,
    prevExpenses,
    prevSavings: prevIncome - prevExpenses,
  };
}

export type CashflowPoint = {
  month: string;
  label: string;
  income: number;
  expenses: number;
  savings: number;
};

export function getCashflow(count = 6, from = addMonthsToKey(todayISO().slice(0, 7), 0)): CashflowPoint[] {
  const months = lastMonths(count, from);
  const start = monthRange(months[0]).start;
  const end = monthRange(months[months.length - 1]).end;

  const rows = all<{ month: string; income: number; expenses: number }>(
    `SELECT substr(t.date, 1, 7) AS month,
       COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS income,
       ${POCKET_EXPENSES_SQL}
     FROM transactions t
     ${ACCOUNT_JOIN_SQL}
     WHERE t.date BETWEEN ? AND ? AND t.counted = 1 AND t.origin != 'share'
     GROUP BY substr(t.date, 1, 7)
     ORDER BY month`,
    [start, end],
  );

  const map = new Map(rows.map((row) => [row.month, row]));
  return months.map((month) => {
    const row = map.get(month);
    const income = Number(row?.income ?? 0);
    const expenses = Number(row?.expenses ?? 0);
    return {
      month,
      label: monthShortLabel(month),
      income,
      expenses,
      savings: income - expenses,
    };
  });
}

export type CategorySpending = {
  id: number;
  name: string;
  color: string;
  icon: string;
  spent: number;
  share: number;
};

export function getCategorySpending(month: string): CategorySpending[] {
  const { start, end } = monthRange(month);
  const rows = all<{ id: number; name: string; color: string; icon: string; spent: number }>(
    `SELECT COALESCE(c.id, 0) AS id,
            COALESCE(c.name, 'Sin categoría') AS name,
            COALESCE(c.color, '#8f8a7a') AS color,
            COALESCE(c.icon, 'CircleEllipsis') AS icon, SUM(t.amount) AS spent
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.type = 'expense' AND t.date BETWEEN ? AND ? AND ${COUNTED_SPENDING_SQL}
     GROUP BY COALESCE(c.id, 0)
     ORDER BY spent DESC`,
    [start, end],
  );
  const total = rows.reduce((sum, row) => sum + Number(row.spent), 0);
  return rows.map((row) => ({
    ...row,
    spent: Number(row.spent),
    share: total > 0 ? (Number(row.spent) / total) * 100 : 0,
  }));
}

/** Gasto real en la cuenta de cada deuda que nació de una compra del plan. */
function purchaseSpendByDebt(): Map<number, number> {
  const rows = all<{ debt_id: number; amount: number }>(
    `SELECT w.purchased_debt_id AS debt_id, t.amount
     FROM wishlist_items w
     JOIN transactions t ON t.id = w.purchased_transaction_id
     WHERE w.purchased_debt_id IS NOT NULL`,
  );
  return new Map(rows.map((row) => [row.debt_id, row.amount]));
}

/**
 * Promedio mensual de lo que entra y de lo que sale de tu bolsillo.
 * shortcut: la ventana incluye el mes en curso aunque no haya terminado, así que
 * a principio de mes el promedio baja un poco. Se arregla promediando solo meses
 * cerrados cuando ya tengas al menos `months` de historia.
 */
export function getMonthlyAverages(months = 3): { income: number; expenses: number } {
  const from = addMonthsToKey(todayISO().slice(0, 7), -(months - 1));
  const rows = all<{ month: string; income: number; expenses: number }>(
    `SELECT substr(t.date, 1, 7) AS month,
       COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS income,
       ${POCKET_EXPENSES_SQL}
     FROM transactions t
     ${ACCOUNT_JOIN_SQL}
     WHERE t.date >= ? AND t.type IN ('income','expense') AND t.counted = 1
       AND t.origin != 'share'
     GROUP BY substr(t.date, 1, 7)`,
    [monthRange(from).start],
  );
  if (!rows.length) return { income: 0, expenses: 0 };

  // Se divide por la ventana, no por los meses que tienen movimientos: si solo
  // un mes de tres tuviera datos, ese mes anomalísimo sería "tu promedio".
  // Como mucho se divide por la historia que realmente existe.
  const first = one<{ month: string | null }>(
    "SELECT MIN(substr(date, 1, 7)) AS month FROM transactions WHERE counted = 1",
  );
  const historyMonths = first?.month
    ? monthsBetween(first.month, todayISO().slice(0, 7)) + 1
    : rows.length;
  const divisor = Math.max(1, Math.min(months, historyMonths));

  const totals = rows.reduce(
    (acc, row) => ({ income: acc.income + Number(row.income), expenses: acc.expenses + Number(row.expenses) }),
    { income: 0, expenses: 0 },
  );
  return {
    income: Math.round(totals.income / divisor),
    expenses: Math.round(totals.expenses / divisor),
  };
}

export function getAnnualTotals(months = 12): {
  income: number;
  expenses: number;
  from: string;
} {
  const from = addMonthsToKey(todayISO().slice(0, 7), -(months - 1));
  const start = monthRange(from).start;
  const row = one<{ income: number; expenses: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expenses
     FROM transactions
     WHERE date >= ? AND type IN ('income','expense') AND counted = 1 AND origin != 'share'`,
    [start],
  );
  return {
    income: Number(row?.income ?? 0),
    expenses: Number(row?.expenses ?? 0),
    from: start,
  };
}

/* ------------------------------------------------------------------ */
/* Budgets                                                             */
/* ------------------------------------------------------------------ */

export function getBudgets(month: string): Budget[] {
  const { start, end } = monthRange(month);
  return all<Budget>(
    `SELECT b.*, c.name AS category_name, COALESCE(c.color, '#8f8a7a') AS category_color,
            COALESCE(c.icon, 'CircleEllipsis') AS category_icon,
            COALESCE((
              SELECT SUM(t.amount) FROM transactions t
              WHERE t.type = 'expense' AND t.category_id = b.category_id
                AND t.date BETWEEN ? AND ? AND ${COUNTED_SPENDING_SQL}
            ), 0) AS spent
     FROM budgets b
     JOIN categories c ON c.id = b.category_id
     WHERE b.month = ?
     ORDER BY c.name`,
    [start, end, month],
  ).map((budget) => ({ ...budget, spent: Number(budget.spent ?? 0) }));
}

export function getBudgetTotals(month: string): {
  budgeted: number;
  spent: number;
  remaining: number;
  percent: number;
} {
  const budgets = getBudgets(month);
  const budgeted = budgets.reduce((sum, item) => sum + item.amount, 0);
  const spent = budgets.reduce((sum, item) => sum + (item.spent ?? 0), 0);
  return {
    budgeted,
    spent,
    remaining: budgeted - spent,
    percent: budgeted > 0 ? (spent / budgeted) * 100 : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Debts                                                               */
/* ------------------------------------------------------------------ */

export type DebtWithMetrics = Debt & {
  /** Fechas con algún pago registrado ("pagar este corte"). */
  paidDates: string[];
  /** Fracción (0–1) de cada cuota que ya salió de tu bolsillo. */
  paidFractions: Map<string, number>;
  currentBalance: number;
  payment: number;
  remainingInterest: number;
  payoffDate: string | null;
  progress: number;
  schedule: AmortizationResult;
  /** Con qué se armó `schedule`: la tabla de amortización lo recalcula con otro abono. */
  scheduleInput: AmortizationInput;
};

export function getDebts(activeOnly = true): Debt[] {
  return all<Debt>(
    `SELECT * FROM debts ${activeOnly ? "WHERE active = 1" : ""} ORDER BY annual_rate_ea DESC, name`,
  );
}

export function debtMetrics(
  debt: Debt,
  asOf = todayISO(),
  card?: CardCycle | null,
  paidAmounts: ReadonlyMap<string, number> = new Map(),
  shares: Array<DebtShare & { payments: DebtSharePayment[] }> = [],
): DebtWithMetrics {
  const scheduleInput = scheduleInputFor(debt, card);
  const schedule = buildSchedule(scheduleInput);
  // Fracción pagada de cada cuota: lo que salió de tu bolsillo sobre el valor
  // de la fila. Tu mitad de una deuda compartida deja la fila a medias (0,5),
  // así que el saldo baja solo por tu parte y la del otro sigue debiéndose.
  // Las marcas viejas (sin monto) se leen como "pagaste tu fracción": es lo que
  // hacían de verdad, y deja debiendo la parte de la otra persona.
  const paid = new Map<string, number>();
  for (const row of schedule.rows) {
    const amount = paidAmounts.get(row.date);
    if (amount === undefined) continue;
    const fraction =
      amount > 0 ? Math.min(1, amount / row.payment) : debtUserFraction({ shares, schedule });
    if (fraction > 0) paid.set(row.date, fraction);
  }
  const split = splitDebtBalance({
    schedule,
    principal: debt.principal,
    asOf,
    paidAmounts,
    shares,
  });
  const currentBalance = split.own + split.others;
  // El interés de una cuota ya pagada tampoco queda por cobrar.
  const remainingInterest = schedule.rows
    .filter((row) => row.date > asOf && (paid.get(row.date) ?? 0) < 1)
    .reduce((sum, row) => sum + Math.round(row.interest * (1 - (paid.get(row.date) ?? 0))), 0);
  const progress =
    debt.principal > 0 ? Math.min(100, Math.max(0, (1 - currentBalance / debt.principal) * 100)) : 0;

  return {
    ...debt,
    paidDates: [...paid.keys()],
    paidFractions: paid,
    currentBalance,
    payment: schedule.monthlyPayment,
    remainingInterest,
    payoffDate: currentBalance > 0 ? schedule.payoffDate : asOf,
    progress,
    schedule,
    scheduleInput,
  };
}

/** Cuánto pagaste de cada cuota, por deuda y fecha. */
function paidMarks(): Map<number, Map<string, number>> {
  const rows = all<{ debt_id: number; due_date: string; paid_amount: number }>(
    "SELECT debt_id, due_date, paid_amount FROM debt_paid_marks",
  );
  const map = new Map<number, Map<string, number>>();
  for (const row of rows) {
    const dates = map.get(row.debt_id) ?? new Map<string, number>();
    dates.set(row.due_date, (dates.get(row.due_date) ?? 0) + row.paid_amount);
    map.set(row.debt_id, dates);
  }
  return map;
}

export function getDebtsWithMetrics(asOf = todayISO()): DebtWithMetrics[] {
  const accounts = new Map(getAccounts(true).map((account) => [account.id, account]));
  const marks = paidMarks();
  const shares = sharesWithPayments();
  return getDebts().map((debt) => {
    const account = debt.account_id ? accounts.get(debt.account_id) : undefined;
    const card =
      account?.type === "credit_card"
        ? { statementDay: account.statement_day, paymentDay: account.payment_day }
        : null;
    return debtMetrics(
      debt,
      asOf,
      card,
      marks.get(debt.id),
      shares.filter((share) => share.debt_id === debt.id),
    );
  });
}

export type DebtAccountLink = {
  id: number;
  name: string;
  type: string;
  /** Negativo cuando la cuenta debe dinero (tarjeta o crédito). */
  balance: number;
  debtIds: number[];
  debtNames: string[];
  /** true = el saldo de esta cuenta suma al total de deuda. */
  counted: boolean;
  /** Motivo por el que la cuenta no suma (si no cuenta). */
  reason: string | null;
  /** Partes de esta cuenta que le corresponden a otras personas. */
  shares: DebtShare[];
  /** Suma pendiente de esas partes. */
  thirdPartyPending: number;
};

export type DebtOverviewItem = DebtWithMetrics & {
  /** true = esta deuda suma al total (cuando no la cubre la cuenta). */
  counted: boolean;
  accountId: number | null;
  accountName: string | null;
  accountBalance: number | null;
  /** Diferencia entre el saldo de la cuenta y el saldo de la deuda. */
  difference: number | null;
  /**
   * Saldo que se usa para proyectar: si la cuenta es la fuente de verdad,
   * manda el saldo de la cuenta; si no, la amortización de la deuda.
   */
  effectiveBalance: number;
  /** Partes de esta deuda que le corresponden a otras personas. */
  shares: DebtShare[];
  /** Suma pendiente de esas partes. */
  thirdPartyPending: number;
  /** Saldo que te corresponde (sin las partes de otras personas). */
  myBalance: number;
};

export type PaidHistoryRow = {
  key: string;
  /** Quién pagó: null = tú. */
  memberName: string | null;
  debtName: string;
  /** Día en que se pagó. */
  date: string;
  /** Cuota que cubre; null = abono libre. */
  dueDate: string | null;
  amount: number;
  /** La cuota que cubre todavía no vence. */
  advance: boolean;
  /** Cómo llegó la plata, en palabras. */
  detail: string;
  /** Tarjeta que falta pagar con esta plata; null = nada pendiente. */
  awaitingCard: string | null;
  /** Lote de "pagar corte" (para deshacerlo) o abono de una persona. */
  batchId: number | null;
  sharePaymentId: number | null;
};

export type DebtOverview = {
  /** Deuda total contada una sola vez (obligación con bancos). */
  totalBalance: number;
  /** Deuda que realmente te corresponde (total − partes de terceros). */
  myTotal: number;
  /** Pendiente que te deben otras personas por deudas compartidas. */
  thirdPartyTotal: number;
  /** Parte de ese pendiente que es capital (sin intereses futuros). */
  thirdPartyPrincipalTotal: number;
  /** Parte del saldo sin mapear que marcaste como que no te corresponde. */
  unmodeledOtherTotal: number;
  /** Parte que viene del módulo de deudas. */
  totalFromDebts: number;
  /** Parte que viene del saldo de tarjetas y créditos. */
  totalFromAccounts: number;
  totalPayment: number;
  /** Cuota mensual que te corresponde (sin las partes de terceros). */
  totalPaymentMine: number;
  totalInterest: number;
  nextPayoff: string | null;
  items: DebtOverviewItem[];
  accounts: DebtAccountLink[];
  /** Pares donde la cuenta y la deuda parecen ser la misma obligación. */
  overlaps: Array<{
    accountId: number;
    accountName: string;
    accountBalance: number;
    debtId: number;
    debtName: string;
    debtBalance: number;
    difference: number;
  }>;
  /** Deudas que comparten una cuenta con modos de conteo mezclados. */
  mixedLinks: Array<{
    accountId: number;
    accountName: string;
    debtNames: string[];
  }>;
  /** Historial de pagos: los tuyos (marcas) y los de cada persona (abonos). */
  paidHistory: PaidHistoryRow[];
  /**
   * El saldo de la cuenta no alcanza a cubrir los planes de pago registrados
   * dentro de ella: falta el movimiento de alguna compra (o esa deuda no es de
   * esta tarjeta). La app cuenta la plata una sola vez, así que manda el saldo
   * del banco y este sobrante queda señalado.
   */
  overSubscribed: Array<{
    accountId: number;
    accountName: string;
    /** Suma de los saldos de las deudas vinculadas a la cuenta. */
    plansTotal: number;
    /** Saldo real de la cuenta. */
    balance: number;
    /** Lo que sobra de planes: plansTotal - balance. */
    overage: number;
    debtNames: string[];
    /**
     * Deudas que nacieron de una compra del plan y cuyo plan de pagos no
     * coincide con el gasto que se registró en la cuenta. Son la causa exacta
     * del faltante; vacía cuando ninguna se puede señalar.
     */
    suspects: Array<{
      name: string;
      /** Lo que se registró como gasto en la cuenta. */
      spent: number;
      /** Lo que la deuda planea sobre esa cuenta. */
      plan: number;
    }>;
  }>;
  /**
   * Saldo de tarjetas/créditos que todavía no está detallado como deuda:
   * cuenta para el total, pero sin cuotas ni plan conocidos.
   */
  unmodeled: Array<{
    accountId: number;
    accountName: string;
    balance: number;
    debtsTotal: number;
    /** Parte de ese saldo que marcaste como que no te corresponde. */
    other: number;
    /** Parte que sí te corresponde. */
    mine: number;
  }>;
};

/* ------------------------------------------------------------------ */
/* Deudas compartidas (partes de terceros)                             */
/* ------------------------------------------------------------------ */

/** Partes con sus abonos, sin cálculos: base de métricas y de getDebtShares. */
function sharesWithPayments(): Array<DebtShare & { payments: DebtSharePayment[] }> {
  const rows = all<DebtShare>(
    `SELECT s.*, m.name AS member_name, d.name AS debt_name,
            d.account_id AS debt_account_id, a.name AS account_name,
            c.id AS card_id, c.name AS card_name
     FROM debt_shares s
     JOIN family_members m ON m.id = s.member_id
     LEFT JOIN debts d ON d.id = s.debt_id
     LEFT JOIN accounts a ON a.id = s.account_id
     LEFT JOIN accounts c ON c.id = COALESCE(s.account_id, d.account_id)
       AND c.type IN ('credit_card','loan')
       AND (d.id IS NULL OR d.account_balance_mode <> 'separate')
     ORDER BY m.name, s.id`,
  );
  const payments = all<DebtSharePayment>(
    `SELECT p.*, a.name AS account_name
     FROM debt_share_payments p
     LEFT JOIN accounts a ON a.id = p.account_id
     ORDER BY p.date DESC, p.id DESC`,
  );
  const byShare = new Map<number, DebtSharePayment[]>();
  for (const payment of payments) {
    const list = byShare.get(payment.share_id) ?? [];
    list.push(payment);
    byShare.set(payment.share_id, list);
  }
  return rows.map((share) => ({ ...share, payments: byShare.get(share.id) ?? [] }));
}

export function getDebtShares(
  asOf = todayISO(),
  /** Métricas ya calculadas: evita rehacer toda la amortización dos veces. */
  precomputedDebts?: DebtWithMetrics[],
): DebtShare[] {
  const debtsById = new Map(
    (precomputedDebts ?? getDebtsWithMetrics(asOf)).map((debt) => [debt.id, debt]),
  );

  return sharesWithPayments().map((share) => {
    const paid = share.payments.reduce((sum, payment) => sum + payment.amount, 0);
    let total = Math.max(0, share.share_amount ?? 0);
    let charged = total;
    let open: DebtShare["openInstallments"] = [];
    const debt = share.debt_id ? debtsById.get(share.debt_id) : undefined;
    if (share.debt_id) {
      // Base: la obligación COMPLETA (capital + intereses del cronograma), no
      // lo que falta: con la base sobre el saldo, cada cuota que pagabas le
      // bajaba también la deuda a la otra persona. Lo que ya había pagado antes
      // de registrar la deuda se anota como abono "solo anotar".
      const obligation = debt ? scheduleObligation(debt.schedule) : 0;
      total = shareTotal(share, obligation);
      charged = debt ? shareCharged(total, debt.principal, debt.schedule, asOf) : total;
      open = debt && share.pay_mode !== "free" ? openInstallments(share, debt.schedule, share.payments) : [];
    }
    return {
      ...share,
      paid,
      total,
      pending: Math.max(0, total - paid),
      // Para restar de tu deuda: capital más intereses que el banco ya cobró.
      // Los futuros no, porque todavía no están en el saldo de la tarjeta.
      principalPending: Math.max(0, charged - paid),
      openInstallments: open,
      overdue: open
        .filter((item) => item.date <= asOf)
        .reduce((sum, item) => sum + item.amount, 0),
    };
  });
}

export function getSharedPendingByMember(asOf = todayISO()): Map<number, number> {
  const pending = new Map<number, number>();
  for (const share of getDebtShares(asOf)) {
    pending.set(
      share.member_id,
      (pending.get(share.member_id) ?? 0) + (share.pending ?? 0),
    );
  }
  return pending;
}

/**
 * Regla de "una obligación, un solo lugar que la cuenta":
 * - Por defecto ('auto') manda el saldo de la cuenta cuando la deuda vive en
 *   una tarjeta o crédito: ese saldo es la verdad de lo que debes hoy y la
 *   deuda queda como plan de pago (cuota, fecha de liberación, intereses).
 * - 'account' = el saldo de la cuenta ya incluye esta deuda.
 * - 'separate' = es una deuda aparte: suma por su amortización y el saldo de
 *   esa cuenta se excluye del total.
 * - Las cuentas sin deuda vinculada siempre cuentan por su saldo.
 */
export function getDebtOverview(asOf = todayISO()): DebtOverview {
  const debts = getDebtsWithMetrics(asOf);
  const allAccounts = getAccounts();
  const debtAccounts = allAccounts.filter((account) =>
    ["credit_card", "loan"].includes(account.type),
  );
  const accountById = new Map(debtAccounts.map((account) => [account.id, account]));

  // Deudas que viven en cada cuenta con saldo de deuda.
  const debtsByAccount = new Map<number, DebtOverviewItem[]>();
  for (const debt of debts) {
    if (!debt.account_id) continue;
    const list = debtsByAccount.get(debt.account_id) ?? [];
    list.push({
      ...debt,
      counted: true,
      accountId: debt.account_id,
      accountName: null,
      accountBalance: null,
      difference: null,
      effectiveBalance: debt.currentBalance,
      shares: [],
      thirdPartyPending: 0,
      myBalance: debt.currentBalance,
    });
    debtsByAccount.set(debt.account_id, list);
  }

  // ¿El saldo de la cuenta cuenta? Si todas sus deudas son "aparte", manda la
  // amortización de las deudas; en cualquier otro caso manda la cuenta.
  const accountCounts = new Map<number, { counted: boolean; reason: string | null }>();
  for (const account of debtAccounts) {
    const linked = debtsByAccount.get(account.id) ?? [];
    const allSeparate =
      linked.length > 0 && linked.every((debt) => debt.account_balance_mode === "separate");
    if (allSeparate) {
      accountCounts.set(account.id, {
        counted: false,
        reason: "Las deudas de esta cuenta están marcadas como deudas aparte.",
      });
    } else {
      accountCounts.set(account.id, { counted: true, reason: null });
    }
  }

  // Partes de terceros por deuda y por cuenta.
  const allShares = getDebtShares(asOf, debts);
  const sharesByDebt = new Map<number, DebtShare[]>();
  const sharesByAccount = new Map<number, DebtShare[]>();
  for (const share of allShares) {
    if (share.debt_id) {
      const list = sharesByDebt.get(share.debt_id) ?? [];
      list.push(share);
      sharesByDebt.set(share.debt_id, list);
    }
    if (share.account_id) {
      const list = sharesByAccount.get(share.account_id) ?? [];
      list.push(share);
      sharesByAccount.set(share.account_id, list);
    }
  }
  const pendingOf = (list: DebtShare[]) =>
    list.reduce((sum, share) => sum + (share.pending ?? 0), 0);

  const items: DebtOverviewItem[] = debts.map((debt) => {
    const account = debt.account_id ? accountById.get(debt.account_id) : undefined;
    const mode = debt.account_balance_mode ?? "auto";
    const hasDebtBalance = account ? account.balance < 0 : false;
    // La deuda queda dentro del saldo de la cuenta si:
    // - está marcada como incluida ('account'), o
    // - está en automático ('auto') y la cuenta tiene saldo de deuda real.
    const insideAccount =
      mode === "account" || (mode === "auto" && hasDebtBalance);
    const counted = !insideAccount;
    const accountBalance = account ? account.balance : null;
    const difference =
      accountBalance !== null && hasDebtBalance
        ? Math.abs(accountBalance) - debt.currentBalance
        : null;
    const shares = sharesByDebt.get(debt.id) ?? [];
    return {
      ...debt,
      counted,
      accountId: debt.account_id,
      accountName: account?.name ?? null,
      accountBalance,
      difference,
      effectiveBalance:
        !counted && accountBalance !== null && hasDebtBalance
          ? Math.abs(accountBalance)
          : debt.currentBalance,
      shares,
      thirdPartyPending: pendingOf(shares),
      // Se resta el capital ajeno (sin intereses futuros) para que la suma de
      // las partes tuyas cuadre exactamente con "Tu deuda".
      myBalance: Math.max(
        0,
        debt.currentBalance -
          shares.reduce((sum, share) => sum + (share.principalPending ?? 0), 0),
      ),
    };
  });

  const accountLinks: DebtAccountLink[] = debtAccounts.map((account) => {
    const linked = debtsByAccount.get(account.id) ?? [];
    const state = accountCounts.get(account.id) ?? { counted: true, reason: null };
    const shares = sharesByAccount.get(account.id) ?? [];
    return {
      id: account.id,
      name: account.name,
      type: account.type,
      balance: account.balance,
      debtIds: linked.map((debt) => debt.id),
      debtNames: linked.map((debt) => debt.name),
      counted: state.counted && account.balance < 0,
      reason: account.balance >= 0 ? null : state.reason,
      shares,
      thirdPartyPending: pendingOf(shares),
    };
  });

  const totalFromDebts = items
    .filter((item) => item.counted)
    .reduce((sum, item) => sum + item.currentBalance, 0);
  const totalFromAccounts = accountLinks
    .filter((link) => link.counted)
    .reduce((sum, link) => sum + Math.abs(link.balance), 0);

  // Solo es una alerta real cuando la deuda supera al saldo de la cuenta:
  // si la cuenta debe más, es normal (una tarjeta agrupa varias compras).
  const overlaps = items
    .filter(
      (item) =>
        item.accountBalance !== null &&
        item.difference !== null &&
        item.difference < -NOISE_FLOOR_CENTS &&
        Math.abs(item.difference) > Math.abs(item.currentBalance) * 0.05,
    )
    .map((item) => ({
      accountId: item.accountId as number,
      accountName: item.accountName ?? "",
      accountBalance: item.accountBalance as number,
      debtId: item.id,
      debtName: item.name,
      debtBalance: item.currentBalance,
      difference: item.difference as number,
    }));

  // Solo importa cuando el efecto es distinto: 'auto' y 'account' terminan igual
  // (la deuda vive dentro del saldo de la cuenta) mientras la cuenta tenga saldo
  // de deuda. 'separate' es el único que suma por su propio lado.
  const mixedLinks: DebtOverview["mixedLinks"] = [];
  for (const account of debtAccounts) {
    const linked = debtsByAccount.get(account.id) ?? [];
    if (linked.length < 2) continue;
    const inside = account.balance < 0;
    const groups = new Set(
      linked.map((debt) => {
        const mode = debt.account_balance_mode ?? "auto";
        return mode === "separate" || !inside ? "aparte" : "dentro";
      }),
    );
    if (groups.size > 1) {
      mixedLinks.push({
        accountId: account.id,
        accountName: account.name,
        debtNames: linked.map((debt) => debt.name),
      });
    }
  }

  // Saldo de la cuenta que todavía no está detallado como deuda.
  const accountsById = new Map(allAccounts.map((account) => [account.id, account]));
  const purchaseSpend = purchaseSpendByDebt();
  const unmodeled: DebtOverview["unmodeled"] = [];
  const overSubscribed: DebtOverview["overSubscribed"] = [];
  let unmodeledOtherTotal = 0;
  for (const link of accountLinks) {
    if (!link.counted) continue;
    const linked = overviewItemsById(items, link.debtIds);
    // Solo las que viven DENTRO de la cuenta: una deuda marcada como aparte
    // suma por su propio lado, así que su plata no está en este saldo.
    const inside = linked.filter((debt) => !debt.counted);
    const debtsTotal = inside.reduce((sum, debt) => sum + debt.currentBalance, 0);
    const remainder = Math.abs(link.balance) - debtsTotal;
    const accountSharesPrincipal = link.shares.reduce(
      (sum, share) => sum + (share.principalPending ?? 0),
      0,
    );
    // El flag "no es mío" habla del saldo del banco, no de tus planes, así que se
    // aplica siempre. Con planes que cubren el saldo se limita a lo sin mapear;
    // cuando los planes lo exceden (dato mal registrado) se limita al saldo menos
    // lo de otras personas, para no descontar la misma plata dos veces.
    const stored = Math.max(0, accountsById.get(link.id)?.unmodeled_other ?? 0);
    const attachable =
      remainder > 0
        ? remainder
        : Math.max(0, Math.abs(link.balance) - accountSharesPrincipal);
    const other = Math.min(stored, attachable);
    unmodeledOtherTotal += other;
    if (remainder > NOISE_FLOOR_CENTS) {
      unmodeled.push({
        accountId: link.id,
        accountName: link.name,
        balance: remainder,
        debtsTotal,
        other,
        mine: Math.max(0, remainder - other - accountSharesPrincipal),
      });
    } else if (remainder < -NOISE_FLOOR_CENTS) {
      const suspects = inside
        .filter((debt) => {
          const spent = purchaseSpend.get(debt.id);
          return spent !== undefined && spent !== debt.principal;
        })
        .map((debt) => ({
          name: debt.name,
          spent: purchaseSpend.get(debt.id) as number,
          plan: debt.principal,
        }));
      overSubscribed.push({
        accountId: link.id,
        accountName: link.name,
        plansTotal: debtsTotal,
        balance: Math.abs(link.balance),
        overage: -remainder,
        suspects,
        // Sin sospechosa señalable, se listan las más recientes: el saldo
        // inicial de la cuenta cubría todo lo anterior.
        debtNames: [...inside]
          .sort((a, b) => b.start_date.localeCompare(a.start_date))
          .map((debt) => debt.name),
      });
    }
  }

  // Cuota + abono extra: el abono también sale del bolsillo cada mes y el
  // calendario lo cobra por fila del cronograma (debtPaymentsInRange).
  const totalPayment = items.reduce(
    (sum, item) => sum + item.payment + item.extra_payment,
    0,
  );
  // Lo mismo, pero solo tu fracción: las partes de terceros no salen de tu bolsillo.
  const totalPaymentMine = items.reduce(
    (sum, item) =>
      sum +
      Math.round(
        (item.payment + item.extra_payment) * debtUserFraction(item),
      ),
    0,
  );
  const totalInterest = items.reduce((sum, item) => sum + item.remainingInterest, 0);
  const thirdPartyTotal =
    items.reduce((sum, item) => sum + item.thirdPartyPending, 0) +
    accountLinks.reduce((sum, link) => sum + link.thirdPartyPending, 0);
  const thirdPartyPrincipalTotal = allShares.reduce(
    (sum, share) => sum + (share.principalPending ?? 0),
    0,
  );
  const totalBalance = totalFromDebts + totalFromAccounts;
  const dates = items
    .map((item) => item.payoffDate)
    .filter((date): date is string => Boolean(date))
    .sort();

  return {
    totalBalance,
    myTotal: Math.max(
      0,
      totalBalance - thirdPartyPrincipalTotal - unmodeledOtherTotal,
    ),
    thirdPartyTotal,
    thirdPartyPrincipalTotal,
    unmodeledOtherTotal,
    totalFromDebts,
    totalFromAccounts,
    totalPayment,
    totalPaymentMine,
    totalInterest,
    nextPayoff: dates.length ? dates[dates.length - 1] : null,
    items,
    accounts: accountLinks,
    overlaps,
    mixedLinks,
    unmodeled,
    overSubscribed,
    paidHistory: buildPaidHistory(items, allShares, asOf),
  };
}

/**
 * Historial de pagos. Los tuyos salen de las marcas (no de los lotes: un lote
 * puede cubrir varias deudas); los de otras personas, de sus abonos.
 */
function buildPaidHistory(
  items: DebtOverviewItem[],
  shares: DebtShare[],
  asOf: string,
): PaidHistoryRow[] {
  const marks = all<{
    id: number;
    debt_id: number;
    due_date: string;
    paid_amount: number;
    batch_id: number | null;
    paid_on: string | null;
    from_name: string | null;
  }>(
    `SELECT m.*, date(b.created_at, 'localtime') AS paid_on, a.name AS from_name
     FROM debt_paid_marks m
     LEFT JOIN debt_payment_batches b ON b.id = m.batch_id
     LEFT JOIN accounts a ON a.id = b.from_account_id
     WHERE m.paid_amount > 0`,
  );
  const byId = new Map(items.map((item) => [item.id, item]));
  const history: PaidHistoryRow[] = [];
  for (const mark of marks) {
    const debt = byId.get(mark.debt_id);
    if (!debt) continue;
    history.push({
      key: `mark-${mark.id}`,
      memberName: null,
      debtName: debt.name,
      date: mark.paid_on ?? mark.due_date,
      dueDate: mark.due_date,
      amount: mark.paid_amount,
      advance: mark.due_date > asOf,
      detail: mark.from_name ? `Desde ${mark.from_name}` : "Abono tuyo",
      awaitingCard: null,
      batchId: mark.batch_id,
      sharePaymentId: null,
    });
  }
  for (const share of shares) {
    for (const payment of share.payments ?? []) {
      const card = share.card_name ?? null;
      const passed = payment.card_transaction_id !== null;
      const viaYou = payment.method === "account" || payment.method === "offset";
      const origin = {
        direct: `Directo a ${payment.account_name ?? card ?? "la tarjeta"}`,
        account: `A ${payment.account_name ?? "tu cuenta"}`,
        offset: "Cruce de cuentas",
        prior: "Solo anotado",
      }[payment.method];
      // Si ya le adelantaste esa parte al banco, no queda nada por pasar.
      const bankStillOwed = share.debt_id
        ? (byId.get(share.debt_id)?.currentBalance ?? 0) > 0
        : true;
      history.push({
        key: `share-${payment.id}`,
        memberName: share.member_name ?? "Otra persona",
        debtName: share.debt_name ?? share.account_name ?? "Deuda compartida",
        date: payment.date,
        dueDate: payment.due_date,
        amount: payment.amount,
        advance: payment.due_date !== null && payment.due_date > asOf,
        detail: viaYou && passed && card ? `${origin} → ${card}` : origin,
        awaitingCard: viaYou && !passed && bankStillOwed ? card : null,
        batchId: null,
        sharePaymentId: payment.id,
      });
    }
  }
  return history.sort(
    (a, b) => b.date.localeCompare(a.date) || a.debtName.localeCompare(b.debtName),
  );
}

function overviewItemsById(
  items: DebtOverviewItem[],
  ids: number[],
): DebtOverviewItem[] {
  return items.filter((item) => ids.includes(item.id));
}

export function getDebtSummary(asOf = todayISO()): {
  totalBalance: number;
  totalPayment: number;
  totalPaymentMine: number;
  totalInterest: number;
  nextPayoff: string | null;
  items: DebtWithMetrics[];
  overview: DebtOverview;
} {
  const overview = getDebtOverview(asOf);
  return {
    totalBalance: overview.totalBalance,
    totalPayment: overview.totalPayment,
    totalPaymentMine: overview.totalPaymentMine,
    totalInterest: overview.totalInterest,
    nextPayoff: overview.nextPayoff,
    items: overview.items,
    overview,
  };
}

/**
 * Prestaciones sociales: pagos de prima que vienen y acumulado de cesantías.
 * shortcut: la base es el salario bruto configurado, fijo para todo el
 * historial; si tu sueldo cambió, los años anteriores quedan subestimados.
 */
export function getBenefits(asOf = todayISO()) {
  const settings = getSettings();
  const benefits: BenefitsInput = {
    grossMonthly: Number(settings.salary_gross || 0),
    startDate: settings.job_start_date || null,
  };
  const salaryDay = Number(settings.salary_day || 0) || null;
  const year = Number(asOf.slice(0, 4));
  const receipts = primaReceiptRows();
  const amounts: PrimaReceipts = Object.fromEntries(
    receipts.map((row) => [primaKey(row.year, row.half), row.amount]),
  );
  // Sin descontar lo recibido: cada pago se muestra con su estado.
  const events = primaEventsInRange(
    benefits,
    isoAddDays(asOf, -PRIMA_LINK_PAST_DAYS),
    isoAddDays(asOf, 450),
    salaryDay,
  ).map((event) => ({
    ...event,
    received: receipts.find((row) => row.year === event.year && row.half === event.half) ?? null,
  }));
  const linkUntil = isoAddDays(asOf, PRIMA_LINK_AHEAD_DAYS);
  return {
    benefits,
    salaryDay,
    asOf,
    /** Próximos pagos de prima que faltan (~15 meses, los dos del año que sigue). */
    upcoming: events.filter((event) => !event.received && event.date >= asOf),
    /**
     * Pagos para la lista: los que vienen, los recibidos y los recientes que
     * pueden haber llegado (`linkable`).
     */
    prima: events
      .map((event) => ({ ...event, linkable: !event.received && event.date <= linkUntil }))
      .filter((event) => event.received || event.linkable || event.date >= asOf),
    /** Ingresos que pueden ser la prima, para vincularlos. */
    primaCandidates: primaCandidates(asOf),
    /** Prima del año calendario (los dos semestres), con lo recibido en vez del cálculo. */
    primaYear: primaYearAmount(year, benefits, undefined, amounts),
    previousPrimaYear: primaYearAmount(year - 1, benefits, undefined, amounts),
    cesantias: cesantiasState(benefits, asOf),
  };
}

/** Una prima puede llegar antes del día de nómina, o vincularse unas semanas después. */
const PRIMA_LINK_PAST_DAYS = 120;
const PRIMA_LINK_AHEAD_DAYS = 60;

type PrimaReceiptRow = {
  year: number;
  half: 1 | 2;
  transaction_id: number;
  amount: number;
  date: string;
  description: string;
};

function primaReceiptRows(): PrimaReceiptRow[] {
  return all<PrimaReceiptRow>(
    `SELECT r.year, r.half, r.transaction_id, t.amount, t.date, t.description
     FROM prima_receipts r JOIN transactions t ON t.id = r.transaction_id
     ORDER BY r.year, r.half`,
  );
}

/** Lo que ya llegó de cada semestre, con el monto del movimiento. */
export function getPrimaReceipts(): PrimaReceipts {
  return Object.fromEntries(
    primaReceiptRows().map((row) => [primaKey(row.year, row.half), row.amount]),
  );
}

/**
 * Ingresos recientes que no vienen de un recurrente ni son ya otra prima. Los
 * que dicen "prima" van primero: es solo el orden, el usuario elige.
 */
function primaCandidates(asOf: string) {
  return all<{ id: number; date: string; amount: number; description: string; account_name: string }>(
    `SELECT t.id, t.date, t.amount, t.description, a.name AS account_name
     FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.type = 'income' AND t.recurring_id IS NULL AND t.date >= ? AND t.date <= ?
       AND t.id NOT IN (SELECT transaction_id FROM prima_receipts)
     ORDER BY (lower(t.description) LIKE '%prima%') DESC, t.date DESC
     LIMIT 30`,
    [isoAddDays(asOf, -PRIMA_LINK_PAST_DAYS - 60), asOf],
  );
}


/* ------------------------------------------------------------------ */
/* Family                                                              */
/* ------------------------------------------------------------------ */

/**
 * Los familiares tal como están en la tabla. Sirve para poblar `select`s sin
 * arrastrar el motor de deudas: `getFamilyMembers` además calcula quién te debe
 * y qué partes compartidas tienes, y eso exige la amortización de cada deuda.
 */
export function getFamilyMemberRefs(): FamilyMember[] {
  return all<FamilyMember>("SELECT * FROM family_members ORDER BY name");
}

export function getFamilyMembers(): FamilyMember[] {
  const members = getFamilyMemberRefs();
  const entryTotals = all<{
    member_id: number;
    they_owe_me: number;
    i_owe_them: number;
  }>(
    `SELECT member_id,
       COALESCE(SUM(CASE WHEN direction = 'they_owe_me' THEN MAX(amount - paid_amount, 0) ELSE 0 END), 0) AS they_owe_me,
       COALESCE(SUM(CASE WHEN direction = 'i_owe_them' THEN MAX(amount - paid_amount, 0) ELSE 0 END), 0) AS i_owe_them
     FROM family_entries
     WHERE status != 'settled'
     GROUP BY member_id`,
  );
  const sharedPending = getSharedPendingByMember();
  const totalsByMember = new Map(entryTotals.map((row) => [row.member_id, row]));

  return members.map((member) => {
    const totals = totalsByMember.get(member.id);
    const theyOweMe = Number(totals?.they_owe_me ?? 0);
    const iOweThem = Number(totals?.i_owe_them ?? 0);
    const shared = sharedPending.get(member.id) ?? 0;
    return {
      ...member,
      they_owe_me: theyOweMe,
      i_owe_them: iOweThem,
      shared_pending: shared,
      net: theyOweMe + shared - iOweThem,
    };
  });
}

const LIQUID_IDS_SQL =
  "(SELECT id FROM accounts WHERE archived = 0 AND type IN ('cash','bank','savings'))";

/** Lo que un movimiento `t` suma hoy a tus cuentas líquidas (mismo criterio que el saldo). */
const LIQUID_EFFECT_SQL = `CASE
  WHEN t.counted = 0 OR t.date > date('now', 'localtime') THEN 0
  ELSE (CASE WHEN t.account_id NOT IN ${LIQUID_IDS_SQL} THEN 0
             WHEN t.type = 'income' THEN t.amount ELSE -t.amount END)
     + (CASE WHEN t.type = 'transfer' AND t.to_account_id IN ${LIQUID_IDS_SQL} THEN t.amount ELSE 0 END)
  END`;

/** Movimientos que creó la app para un préstamo `e`: el desembolso y sus abonos. */
const ENTRY_LINKED_SQL = "(t.id = e.transaction_id OR t.family_entry_id = e.id)";

/**
 * Qué borra eliminar a cada familiar: los movimientos de sus préstamos y los de
 * sus partes en deudas compartidas (ver `deleteFamilyMember`).
 */
export function getMemberDeletionImpacts(): Record<number, DeletionImpact> {
  const rows = all<{ member_id: number; count: number; total: number }>(
    `SELECT linked.member_id, COUNT(*) AS count, COALESCE(SUM(${LIQUID_EFFECT_SQL}), 0) AS total
     FROM (
       SELECT e.member_id, t.id FROM family_entries e JOIN transactions t ON ${ENTRY_LINKED_SQL}
       UNION
       SELECT s.member_id, p.transaction_id FROM debt_share_payments p JOIN debt_shares s ON s.id = p.share_id
       UNION
       SELECT s.member_id, p.card_transaction_id FROM debt_share_payments p JOIN debt_shares s ON s.id = p.share_id
     ) linked
     JOIN transactions t ON t.id = linked.id
     GROUP BY linked.member_id`,
  );
  return Object.fromEntries(
    rows.map((row) => [row.member_id, { count: row.count, total: row.total }]),
  );
}

export function getFamilyEntries(memberId?: number): FamilyEntry[] {
  const where = memberId ? "WHERE e.member_id = ?" : "";
  return all<FamilyEntry>(
    `SELECT e.*, m.name AS member_name, a.name AS account_name,
            t.description AS transaction_description,
            t.date AS transaction_date,
            t.amount AS transaction_amount,
            t.counted AS transaction_counted,
            (SELECT COUNT(*) FROM transactions t WHERE ${ENTRY_LINKED_SQL}) AS linked_count,
            (SELECT COALESCE(SUM(${LIQUID_EFFECT_SQL}), 0)
             FROM transactions t WHERE ${ENTRY_LINKED_SQL}) AS linked_total
     FROM family_entries e
     JOIN family_members m ON m.id = e.member_id
     LEFT JOIN accounts a ON a.id = e.account_id
     LEFT JOIN transactions t ON t.id = e.transaction_id
     ${where}
     ORDER BY e.date DESC, e.id DESC`,
    memberId ? [memberId] : [],
  );
}

export function getFamilySummary(): {
  theyOweMe: number;
  iOweThem: number;
  sharedPending: number;
  theyOweMeTotal: number;
  net: number;
  members: FamilyMember[];
  entries: FamilyEntry[];
  shares: DebtShare[];
} {
  const members = getFamilyMembers();
  const theyOweMe = members.reduce((sum, member) => sum + (member.they_owe_me ?? 0), 0);
  const iOweThem = members.reduce((sum, member) => sum + (member.i_owe_them ?? 0), 0);
  const sharedPending = members.reduce((sum, member) => sum + (member.shared_pending ?? 0), 0);
  return {
    theyOweMe,
    iOweThem,
    sharedPending,
    theyOweMeTotal: theyOweMe + sharedPending,
    net: theyOweMe + sharedPending - iOweThem,
    members,
    entries: getFamilyEntries(),
    shares: getDebtShares(),
  };
}

/* ------------------------------------------------------------------ */
/* Recurring                                                           */
/* ------------------------------------------------------------------ */

export function getRecurringRules(): RecurringRule[] {
  return all<RecurringRule>(
    `SELECT r.*, a.name AS account_name, c.name AS category_name,
            COALESCE(c.color, '#8f8a7a') AS category_color
     FROM recurring_rules r
     LEFT JOIN accounts a ON a.id = r.account_id
     LEFT JOIN categories c ON c.id = r.category_id
     ORDER BY r.active DESC, r.next_run`,
  );
}

export function getUpcomingRecurring(month: string): RecurringRule[] {
  const { start, end } = monthRange(month);
  // El estado (pausa, "Ya pagué") se lee con la misma función que el calendario.
  return all<RecurringRule>(
    `SELECT r.*, a.name AS account_name, c.name AS category_name,
            COALESCE(c.color, '#8f8a7a') AS category_color
     FROM recurring_rules r
     LEFT JOIN accounts a ON a.id = r.account_id
     LEFT JOIN categories c ON c.id = r.category_id
     WHERE r.active = 1 AND r.reserve = 0 AND r.next_run BETWEEN ? AND ?
     ORDER BY r.next_run`,
    [start, end],
  ).filter((rule) => !isSkippedOn(rule, rule.next_run));
}

/* ------------------------------------------------------------------ */
/* Wishlist / plan de compras                                          */
/* ------------------------------------------------------------------ */

export function getWishlistItems(status?: WishlistStatus): WishlistItem[] {
  const where = status ? "WHERE w.status = ?" : "";
  return all<WishlistItem>(
    `SELECT w.*, c.name AS category_name,
            COALESCE(c.color, '#8f8a7a') AS category_color,
            COALESCE(c.icon, 'ShoppingBag') AS category_icon,
            a.name AS account_name, a.statement_day, a.payment_day, a.credit_limit
     FROM wishlist_items w
     LEFT JOIN categories c ON c.id = w.category_id
     LEFT JOIN accounts a ON a.id = w.account_id
     ${where}
     ORDER BY CASE w.status WHEN 'planned' THEN 0 WHEN 'purchased' THEN 1 ELSE 2 END,
              CASE w.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
              w.target_date IS NULL, w.target_date, w.id DESC`,
    status ? [status] : [],
  );
}

/**
 * Entradas del calendario derivadas de los ajustes, calculadas UNA vez.
 *
 * Antes cada ruta armaba su propio bloque (cinco copias casi idénticas de
 * "reglas + familia + deudas + salario"), así que cualquier regla nueva había
 * que acordarse de pasarla en las cinco. Aquí se deriva una vez y `eventsFor`
 * la usa en todas.
 */
type SalaryMode =
  /** Hay regla del sueldo: ella dice cuándo llega, y si está pausada. */
  | "managed"
  /** Ingreso configurado pero sin regla todavía (p. ej. sin cuentas). */
  | "virtual"
  | "none";

function calendarSources(settings: Settings, debts: DebtWithMetrics[]) {
  const salaryDay = Number(settings.salary_day || 0) || null;
  const salaryDay2 = Number(settings.salary_day_2 || 0) || null;
  const averages = getMonthlyAverages(3);
  // monthly_income es la red: cuando usas el bloque de sueldo, la app lo guarda
  // como neto + auxilios. No se suman aquí otra vez.
  const configuredIncome = Number(settings.monthly_income || 0);
  const rules = getRecurringRules();
  const recurring = rules.filter((rule) => rule.active);
  // Una regla pausada sigue mandando: por eso se buscan en todas, no solo en
  // las activas. Si no, pausar el sueldo haría volver el sueldo virtual.
  const mode: SalaryMode = rules.some((rule) => rule.managed)
    ? "managed"
    : configuredIncome > 0 && salaryDay
      ? "virtual"
      : "none";
  return {
    salary: {
      mode,
      active: mode === "virtual" || recurring.some((rule) => rule.managed),
      /** Lo que genera el sueldo virtual por mes. */
      virtualIncome: configuredIncome,
    },
    salaryDay,
    salaryDay2,
    /** Ingreso de un mes cuando no hay regla gestionada que diga cuál es. */
    monthlyIncome: configuredIncome > 0 ? configuredIncome : averages.income,
    monthlyExpenses: averages.expenses,
    recurring,
    debts,
    family: getFamilyEntries()
      .filter((entry) => entry.direction === "i_owe_them" && entry.status !== "settled")
      .map((entry) => ({
        id: entry.id,
        member_name: entry.member_name ?? "familiar",
        amount: Math.max(0, entry.amount - entry.paid_amount),
        due_date: entry.due_date,
      })),
    /** Prima: base = salario ordinario bruto, día de pago = día de la nómina. */
    benefits: {
      grossMonthly: Number(settings.salary_gross || 0),
      startDate: settings.job_start_date || null,
    } satisfies BenefitsInput,
    /** Semestres de prima que ya llegaron: el calendario no los espera. */
    primaReceipts: getPrimaReceipts(),
  };
}

/** Tarjetas con su saldo, para el aviso de cupo del calendario. */
function cardLikes() {
  return getAccounts()
    .filter((account) => account.type === "credit_card")
    .map((card) => ({
      id: card.id,
      name: card.name,
      statement_day: card.statement_day,
      payment_day: card.payment_day,
      credit_limit: card.credit_limit,
      balance: card.balance,
    }));
}

/** Eventos de un rango, con las mismas reglas para toda la app (prima incluida). */
function eventsFor(
  sources: ReturnType<typeof calendarSources>,
  input: {
    from: string;
    to: string;
    /** Plan y tarjetas de la request, traídos una vez y reutilizados por cada rango. */
    plan?: { wishlist: WishlistItem[]; cards: ReturnType<typeof cardLikes> };
  },
): CalendarEvent[] {
  const salaryRule = sources.recurring.find((rule) => rule.managed === "salary");
  return buildCalendarEvents({
    from: input.from,
    to: input.to,
    salaryDay: sources.salaryDay,
    salaryDay2: sources.salaryDay2,
    monthlyIncome: sources.salary.virtualIncome,
    virtualSalary: sources.salary.mode === "virtual",
    recurring: sources.recurring,
    debts: sources.debts,
    family: sources.family,
    // La prima sigue al sueldo: no llega en los días en que está en pausa.
    prima: sources.salary.active
      ? primaEventsInRange(
          sources.benefits,
          input.from,
          input.to,
          sources.salaryDay,
          sources.primaReceipts,
        ).filter((event) => !salaryRule || !isPausedOn(salaryRule, event.date))
      : [],
    ...(input.plan ? { wishlist: input.plan.wishlist, cards: input.plan.cards } : {}),
  });
}

/** Próximo sueldo desde una fecha (incluyéndola); null si está pausado o no hay. */
function nextSalaryFrom(
  sources: ReturnType<typeof calendarSources>,
  from: string,
): string | null {
  if (sources.salary.mode === "none") return null;
  if (sources.salary.mode === "virtual") {
    return nextSalaryDate(from, sources.salaryDay, sources.salaryDay2);
  }
  const to = isoAddDays(from, 400);
  const dates = sources.recurring
    .filter((rule) => rule.managed)
    .flatMap((rule) => recurringOccurrences(rule, from, to).slice(0, 1));
  return dates.sort()[0] ?? null;
}

/** El horizonte más largo que ofrece la página de proyección. */
const INCOME_MONTHS = 24;

/**
 * Ingreso programado de cada mes, desde el mes en curso. Sale de los mismos
 * eventos del calendario, así que una pausa o un cambio de sueldo se ve igual en
 * los dos. El mes en curso suma lo que las reglas ya registraron. Sin regla del
 * sueldo devuelve null: cada pantalla usa su promedio.
 */
function incomeByMonth(
  sources: ReturnType<typeof calendarSources>,
  today: string,
): number[] | null {
  if (sources.salary.mode !== "managed") return null;
  const months = nextMonths(INCOME_MONTHS, today.slice(0, 7));
  const from = monthRange(months[0]).start;
  const posted = one<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM transactions
     WHERE type = 'income' AND recurring_id IS NOT NULL AND counted = 1 AND date BETWEEN ? AND ?`,
    [from, monthRange(months[0]).end],
  );
  const totals = new Map<string, number>([[months[0], Number(posted?.total ?? 0)]]);
  const events = eventsFor(
    { ...sources, debts: [], family: [] },
    { from, to: monthRange(months[months.length - 1]).end },
  );
  for (const event of events) {
    if (event.kind !== "salary" && event.kind !== "income") continue;
    const month = event.date.slice(0, 7);
    totals.set(month, (totals.get(month) ?? 0) + event.amount);
  }
  return months.map((month) => totals.get(month) ?? 0);
}

export type PlanningContext = {
  today: string;
  liquid: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  debtPayments: number;
  totalDebt: number;
  maxDebtRate: number;
  emergencyMonths: number;
  /** Ingreso programado de cada mes desde el actual; null sin regla del sueldo. */
  monthlyIncomeByMonth: number[] | null;
  nextSalaryDate: string | null;
  /** La regla del sueldo existe pero está en pausa: no hay próximo pago. */
  salaryPaused: boolean;
  nextSalaryAfterToday: string | null;
  daysToSalary: number | null;
  pendingUntilSalary: number;
  /** Salidas concretas que forman `pendingUntilSalary` (con fecha). */
  pendingEvents: CalendarEvent[];
  /** Flujo de caja futuro (~9 meses) para proyectar saldos a una fecha. */
  cashflow: CashflowEvent[];
  freeThisMonth: number;
  availableNow: number;
  salaryDay: number | null;
  salaryDay2: number | null;
  plannedTotal: number;
  plannedCount: number;
};

type PlanningBase = {
  settings: Settings;
  debt: ReturnType<typeof getDebtSummary>;
  sources: ReturnType<typeof calendarSources>;
};

/**
 * Lo que entra al % de endeudamiento (sección Crédito y tarjeta del dashboard).
 * - Ingreso: "Ingreso mensual" de Ajustes (lo que miraría un banco); si no hay,
 *   el promedio de ingresos de 3 meses.
 * - Cuotas: completas (con abono guardado) de las deudas con saldo y de 2 o más
 *   cuotas. Una compra de 1 cuota es el pago de la tarjeta, no una cuota
 *   mensual; una deuda pagada no tiene cuota. Se cuenta la cuota completa aunque
 *   parte sea de otra persona: el banco evalúa la deuda a tu nombre.
 */
export function dtiInputs(
  settings: Settings,
  items: Array<Pick<DebtWithMetrics, "currentBalance" | "term_months" | "payment" | "extra_payment">>,
): { netIncome: number; existingInstallments: number; dtiLimit: number } {
  return {
    netIncome: Number(settings.monthly_income || 0) || getMonthlyAverages(3).income,
    existingInstallments: items
      .filter((item) => item.currentBalance > 0 && item.term_months > 1)
      .reduce((sum, item) => sum + item.payment + item.extra_payment, 0),
    dtiLimit: Number(settings.dti_limit || 30),
  };
}

/** Deudas y fuentes del calendario: lo caro de calcular, una vez por request. */
function planningBase(): PlanningBase {
  const settings = getSettings();
  const debt = getDebtSummary();
  return { settings, debt, sources: calendarSources(settings, debt.items) };
}

/** `base` evita recalcular deudas y fuentes cuando quien llama ya las tiene. */
export function getPlanningContext(base: PlanningBase = planningBase()): PlanningContext {
  const { settings, debt, sources } = base;
  const today = todayISO();
  const liquid = getLiquidBalance();
  const { monthlyExpenses, salaryDay, salaryDay2 } = sources;
  const monthlyIncomeByMonth = incomeByMonth(sources, today);
  const monthlyIncome = monthlyIncomeByMonth?.[0] ?? sources.monthlyIncome;
  // Solo tu parte de las cuotas: las asignadas a otras personas no salen de tu bolsillo.
  const debtPayments = debt.totalPaymentMine;
  const maxDebtRate = debt.items.reduce(
    (max, item) => Math.max(max, item.annual_rate_ea),
    0,
  );
  const nextSalary = nextSalaryFrom(sources, today);
  const nextSalaryAfter = nextSalaryFrom(sources, isoAddDays(today, 1));

  const from = isoAddDays(today, 1);
  const to = nextSalaryAfter ?? isoAddDays(today, 45);
  const events = eventsFor(sources, { from, to });
  // Flujo de caja a ~9 meses para proyectar el saldo a una fecha de pago.
  const cashflowEvents = eventsFor(sources, { from, to: isoAddDays(today, 270) });
  const cashflow: CashflowEvent[] = cashflowEvents
    .filter((event) => !event.informational && event.amount !== 0)
    .map((event) => ({
      id: event.id,
      date: event.date,
      amount: event.amount,
      label: event.label,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const pendingEvents = events.filter(
    (event) => !event.informational && event.amount < 0,
  );
  const pendingUntilSalary = pendingEvents.reduce(
    (sum, event) => sum + Math.abs(event.amount),
    0,
  );
  const freeThisMonth = monthlyIncome - monthlyExpenses - debtPayments;
  const wishlist = getWishlistItems();
  const planned = wishlist.filter((item) => item.status === "planned");

  return {
    today,
    liquid,
    monthlyIncome,
    monthlyExpenses,
    debtPayments,
    // Solo tu deuda: las partes de otras personas no cuentan para tu endeudamiento.
    totalDebt: debt.overview.myTotal,
    maxDebtRate,
    emergencyMonths: Number(settings.emergency_months || 3),
    monthlyIncomeByMonth,
    nextSalaryDate: nextSalary,
    salaryPaused: sources.salary.mode === "managed" && !sources.salary.active,
    nextSalaryAfterToday: nextSalaryAfter,
    daysToSalary: nextSalary ? daysUntil(nextSalary) : null,
    pendingUntilSalary,
    pendingEvents,
    cashflow,
    freeThisMonth,
    availableNow: liquid - pendingUntilSalary,
    salaryDay,
    salaryDay2,
    plannedTotal: planned.reduce((sum, item) => sum + item.amount, 0),
    plannedCount: planned.length,
  };
}

export function getCalendarData(month: string) {
  const base = planningBase();
  const { sources } = base;
  const planning = getPlanningContext(base);
  const { start, end } = monthRange(month);

  const plan = { wishlist: getWishlistItems("planned"), cards: cardLikes() };
  const events = eventsFor(sources, { from: start, to: end, plan });

  const flow = flowRange(planning.today);
  const flowEvents = eventsFor(sources, { from: flow.from, to: flow.to, plan });
  const timeline = buildCalendarTimeline({
    from: flow.from,
    to: flow.to,
    startBalance: planning.liquid,
    events: flowEvents,
    nextSalaryDate: nextSalaryFrom(sources, flow.from),
  });

  return {
    month,
    monthName: monthLabel(month),
    monthStart: start,
    monthEnd: end,
    events,
    timeline,
    planning,
    cards: plan.cards,
  };
}

export function getUpcomingEvents(days = 35, sources = planningBase().sources) {
  const today = todayISO();
  return eventsFor(sources, {
    from: isoAddDays(today, 1),
    to: isoAddDays(today, days),
    plan: { wishlist: getWishlistItems("planned"), cards: cardLikes() },
  });
}

/* ------------------------------------------------------------------ */
/* Projection                                                          */
/* ------------------------------------------------------------------ */

/** Meses que carga la proyección, contando el actual. La pantalla recorta. */
export const PROJECTION_MAX_MONTHS = 24;

/**
 * Gasto variable: el que no viene de una regla, ni de un pago en lote, ni es la
 * parte de otra persona, ni una compra del plan (esas entran por su grupo). Es
 * consumo: incluye la tarjeta, a diferencia de la regla del bolsillo, porque en
 * la proyección el pago de la tarjeta no es un evento.
 */
const VARIABLE_SPENDING_SQL = `t.type = 'expense' AND ${COUNTED_SPENDING_SQL}
  AND t.recurring_id IS NULL AND t.payment_batch_id IS NULL
  AND t.id NOT IN (SELECT purchased_transaction_id FROM wishlist_items
                   WHERE purchased_transaction_id IS NOT NULL)`;

/** Hasta 90 días hacia atrás, o desde el primer movimiento si hay menos. */
const VARIABLE_WINDOW_DAYS = 90;

/**
 * Tasa diaria del gasto variable por categoría en el periodo observado y lo ya
 * gastado este mes, sin las compras con tarjeta que ya son deudas a cuotas.
 */
export function getVariableSpending(
  today = todayISO(),
  debtItems: DebtOverviewItem[] = getDebtOverview(today).items,
): VariableSpending {
  const first = one<{ date: string | null }>(
    "SELECT MIN(date) AS date FROM transactions WHERE counted = 1 AND date <= ?",
    [today],
  )?.date;
  if (!first) {
    return { windowDays: 0, windowStart: null, categories: [], installments: { windowTotal: 0, thisMonth: 0 } };
  }
  const earliest = isoAddDays(today, -(VARIABLE_WINDOW_DAYS - 1));
  const windowStart = first > earliest ? first : earliest;
  const windowDays = daysInclusive(windowStart, today);
  const month = today.slice(0, 7);

  // Gasto por categoría, cuenta y mes: la resta de compras a cuotas se reparte
  // dentro de cada tarjeta y mes, en proporción a lo gastado.
  const rows = all<{
    id: number;
    name: string;
    color: string;
    account_id: number | null;
    month: string;
    spent: number;
  }>(
    `SELECT COALESCE(c.id, 0) AS id,
            COALESCE(c.name, 'Sin categoría') AS name,
            COALESCE(c.color, '#8f8a7a') AS color,
            t.account_id, substr(t.date, 1, 7) AS month,
            SUM(t.amount) AS spent
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${VARIABLE_SPENDING_SQL} AND t.date BETWEEN ? AND ?
     GROUP BY COALESCE(c.id, 0), t.account_id, substr(t.date, 1, 7)`,
    [windowStart, today],
  );

  // Una compra a cuotas con tarjeta es un gasto de la tarjeta y además una deuda
  // cuyas cuotas ya salen en el grupo de cuotas. Por tarjeta y mes se resta el
  // capital de las deudas que viven dentro de ese saldo y nacieron ese mes, sin
  // pasar de lo gastado. Las del plan no: su gasto ya se excluyó arriba.
  const spentByAccountMonth = new Map<string, number>();
  for (const row of rows) {
    if (row.account_id == null) continue;
    const key = `${row.account_id}|${row.month}`;
    spentByAccountMonth.set(key, (spentByAccountMonth.get(key) ?? 0) + Number(row.spent));
  }
  const planDebtIds = new Set(
    all<{ id: number }>(
      "SELECT purchased_debt_id AS id FROM wishlist_items WHERE purchased_debt_id IS NOT NULL",
    ).map((row) => row.id),
  );
  const principalByAccountMonth = new Map<string, number>();
  for (const item of debtItems) {
    if (item.counted || item.accountId == null || planDebtIds.has(item.id)) continue;
    if (item.start_date < windowStart || item.start_date > today) continue;
    const key = `${item.accountId}|${item.start_date.slice(0, 7)}`;
    principalByAccountMonth.set(key, (principalByAccountMonth.get(key) ?? 0) + item.principal);
  }
  /** Parte del gasto de esa tarjeta y mes que NO es una compra a cuotas. */
  const keepFactor = new Map<string, number>();
  let installmentsTotal = 0;
  let installmentsThisMonth = 0;
  for (const [key, principal] of principalByAccountMonth) {
    const spent = spentByAccountMonth.get(key) ?? 0;
    const amount = Math.min(principal, spent);
    if (spent > 0) keepFactor.set(key, 1 - amount / spent);
    installmentsTotal += amount;
    if (key.endsWith(`|${month}`)) installmentsThisMonth += amount;
  }

  const byCategory = new Map<number, VariableSpending["categories"][number] & { spent: number }>();
  for (const row of rows) {
    const factor = keepFactor.get(`${row.account_id}|${row.month}`) ?? 1;
    const spent = Number(row.spent) * factor;
    const current = byCategory.get(row.id) ?? {
      id: row.id,
      name: row.name,
      color: row.color,
      dailyRate: 0,
      spentThisMonth: 0,
      spent: 0,
    };
    current.spent += spent;
    if (row.month === month) current.spentThisMonth += spent;
    byCategory.set(row.id, current);
  }

  return {
    windowDays,
    windowStart,
    categories: [...byCategory.values()]
      .filter((category) => category.spent > 0)
      .sort((a, b) => b.spent - a.spent)
      .map(({ spent, ...category }) => ({
        ...category,
        dailyRate: spent / windowDays,
        spentThisMonth: Math.round(category.spentThisMonth),
      })),
    installments: { windowTotal: installmentsTotal, thisMonth: installmentsThisMonth },
  };
}

/**
 * Ajustes guardados de la proyección, sin las referencias a datos que ya no
 * existen (una categoría borrada, una deuda saldada, una entrada de Familia
 * cobrada). Si el JSON no se puede leer, valores por defecto y un aviso.
 */
export function getProjectionSettings(): { settings: ProjectionSettings; warning: string | null } {
  const { settings, warning } = parseProjectionSettings(getSetting(PROJECTION_SETTINGS_KEY, ""));
  const ids = (sql: string) => new Set(all<{ id: number }>(sql).map((row) => row.id));
  const categories = ids("SELECT id FROM categories");
  const debts = ids("SELECT id FROM debts WHERE active = 1");
  const cards = ids("SELECT id FROM accounts WHERE type = 'credit_card' AND archived = 0");
  const receivables = ids(
    "SELECT id FROM family_entries WHERE direction = 'they_owe_me' AND status != 'settled'",
  );
  const byCategory = settings.variable.byCategory.filter(
    (item) => item.categoryId === 0 || categories.has(item.categoryId),
  );
  const scenarios = settings.scenarios.filter((scenario) => {
    switch (scenario.type) {
      case "extra_payment":
        return debts.has(scenario.debtId);
      case "card_purchase":
        return cards.has(scenario.cardId);
      case "receivable":
        return scenario.familyEntryId == null || receivables.has(scenario.familyEntryId);
      default:
        return true;
    }
  });
  const dropped =
    settings.variable.byCategory.length - byCategory.length + settings.scenarios.length - scenarios.length;
  return {
    settings: { variable: { ...settings.variable, byCategory }, scenarios },
    warning:
      warning ??
      (dropped > 0
        ? dropped === 1
          ? "Se ignoró 1 ajuste que apuntaba a datos que ya no existen."
          : `Se ignoraron ${dropped} ajustes que apuntaban a datos que ya no existen.`
        : null),
  };
}

export type ProjectionData = {
  today: string;
  /** Primer día del recorrido: mañana. */
  from: string;
  /** Último día de los `PROJECTION_MAX_MONTHS` meses. */
  to: string;
  liquid: number;
  /** Base sin gasto variable (ese lo arma el motor con los ajustes). */
  events: ProjectionEvent[];
  variable: VariableSpending;
  debtLines: DebtLine[];
  debts: Array<{
    id: number;
    name: string;
    myBalance: number;
    payoffDate: string | null;
    /** 100 % de otra persona: no cuenta en tu flujo ("De otro"). */
    fromOther: boolean;
  }>;
  /** Lo que te deben: no entra en la base, solo con el escenario. */
  receivables: Array<{
    id: number;
    memberName: string;
    description: string;
    amount: number;
    dueDate: string | null;
  }>;
  capacity: { netIncome: number; existingInstallments: number; dtiLimit: number };
  /** Lo que necesitan los escenarios ("Ingreso mensual" de Ajustes, deudas y tarjetas). */
  scenarioInputs: {
    monthlyIncome: number;
    debts: ScenarioDebt[];
    cards: ScenarioCard[];
  };
  /** Ajustes del variable y escenarios guardados. */
  settings: ProjectionSettings;
  /** Aviso si lo guardado no se pudo leer o apuntaba a datos borrados. */
  settingsWarning: string | null;
};

/** Primer día `day` desde `from` (incluido). */
function nextDayOfMonth(from: string, day: number): string {
  const candidate = clampDayOfMonth(`${from.slice(0, 7)}-01`, day);
  if (candidate >= from) return candidate;
  return clampDayOfMonth(`${addMonthsToKey(from.slice(0, 7), 1)}-01`, day);
}

/**
 * Base de la proyección: los eventos del calendario de los próximos 24 meses y
 * lo que el calendario no trae con monto (familia, plan, saldo de tarjeta sin
 * cuotas, apartados siguientes y lo vencido sin pagar de este mes).
 */
export function getProjectionData(base: PlanningBase = planningBase()): ProjectionData {
  const { settings, debt, sources } = base;
  const today = todayISO();
  const from = isoAddDays(today, 1);
  const to = monthEnd(addMonthsToKey(today.slice(0, 7), PROJECTION_MAX_MONTHS - 1));
  const monthStart = `${today.slice(0, 7)}-01`;
  // Sin familia: el calendario la trae en 0 y aquí se arma con monto.
  const calendar = { ...sources, family: [] };

  const events: ProjectionEvent[] = toProjectionEvents(eventsFor(calendar, { from, to }));

  // Lo que vencía este mes y sigue sin pagar todavía va a salir: el saldo de hoy
  // no lo descuenta.
  for (const event of toProjectionEvents(eventsFor(calendar, { from: monthStart, to: today }))) {
    if (event.amount >= 0 || event.reserved || event.date < monthStart) continue;
    events.push({
      ...event,
      id: `overdue-${event.id}`,
      date: from,
      label: `Pendiente: ${event.label}`,
      meta: `Era para el ${event.date}`,
    });
  }

  // El calendario solo muestra el apartado vigente; la proyección cuenta además
  // cada periodo siguiente como gasto en su fecha.
  for (const rule of sources.recurring) {
    if (!rule.reserve) continue;
    let date = reserveIsOpen(rule, today)
      ? nextReserveDate(rule, today)
      : advanceRecurring(rule.next_run, rule);
    for (let guard = 0; date <= to && guard < 1000; guard += 1, date = advanceRecurring(date, rule)) {
      if (rule.end_date && date > rule.end_date) break;
      if (date < from || isPausedOn(rule, date)) continue;
      events.push({
        id: `reserve-next-${rule.id}-${date}`,
        date,
        kind: "expense",
        label: `Se aparta: ${rule.name}`,
        amount: -rule.amount,
        informational: false,
        group: "fixed",
      });
    }
  }

  // Familia: lo que debes entra en su fecha (sin fecha o vencido, mañana). Lo que
  // te deben no entra en la base.
  const receivables: ProjectionData["receivables"] = [];
  for (const entry of getFamilyEntries()) {
    if (entry.status === "settled") continue;
    const remaining = Math.max(0, entry.amount - entry.paid_amount);
    if (remaining <= 0) continue;
    const memberName = entry.member_name ?? "familiar";
    if (entry.direction === "they_owe_me") {
      receivables.push({
        id: entry.id,
        memberName,
        description: entry.description,
        amount: remaining,
        dueDate: entry.due_date,
      });
      continue;
    }
    const date = entry.due_date && entry.due_date >= from ? entry.due_date : from;
    if (date > to) continue;
    events.push({
      id: `family-${entry.id}`,
      date,
      kind: "expense",
      label: `Debo a ${memberName}`,
      amount: -remaining,
      informational: false,
      meta: entry.description || undefined,
      group: "family",
    });
  }

  // Compras del plan, con las mismas cuotas que calcula el Plan de compras.
  const planItems: WishlistPlanItem[] = getWishlistItems("planned").map((item) => ({
    id: item.id,
    name: item.name,
    amount: item.amount,
    targetDate: item.target_date,
    method: item.payment_method,
    installments: item.installments,
    card:
      item.payment_method === "credit_card"
        ? {
            statementDay: item.statement_day ?? null,
            paymentDay: item.payment_day ?? null,
            creditLimit: item.credit_limit ?? null,
            balance: 0,
          }
        : null,
  }));
  wishlistPlanOutflows(planItems, today).outflows.forEach((outflow, index) => {
    const date = outflow.date < from ? from : outflow.date;
    if (date > to) return;
    events.push({
      id: `plan-${outflow.itemId}-${index}`,
      date,
      kind: "expense",
      label: outflow.label,
      amount: -outflow.amount,
      informational: false,
      meta: "Plan de compras",
      group: "plan",
    });
  });

  // Saldo de tarjeta que no está detallado como deuda: se paga una vez, en la
  // próxima fecha de pago de esa tarjeta.
  const accountsById = new Map(getAccounts().map((account) => [account.id, account]));
  const debtLines: DebtLine[] = [];
  for (const card of debt.overview.unmodeled) {
    if (card.mine <= 0) continue;
    const date = nextDayOfMonth(from, accountsById.get(card.accountId)?.payment_day ?? 5);
    events.push({
      id: `card-${card.accountId}-${date}`,
      date,
      kind: "card",
      label: `Pago ${card.accountName} (saldo sin cuotas)`,
      amount: -card.mine,
      informational: false,
      meta: "Saldo que no está registrado como deuda",
      group: "card",
    });
    debtLines.push({
      id: `card-${card.accountId}`,
      name: card.accountName,
      balanceToday: card.mine,
      fraction: 1,
      rows: [],
      until: date,
    });
  }

  const debts: ProjectionData["debts"] = [];
  const scenarioDebts: ScenarioDebt[] = [];
  for (const item of debt.overview.items) {
    if (item.currentBalance <= 0) continue;
    const fraction = debtUserFraction(item);
    scenarioDebts.push({
      id: item.id,
      name: item.name,
      fraction,
      currentBalance: item.currentBalance,
      myBalance: item.myBalance,
      monthlyPayment: item.schedule.monthlyPayment,
      scheduleInput: item.scheduleInput,
      rows: item.schedule.rows,
      paidFractions: [...item.paidFractions.entries()],
    });
    debts.push({
      id: item.id,
      name: item.name,
      myBalance: item.myBalance,
      payoffDate: item.payoffDate,
      fromOther: fraction === 0,
    });
    if (fraction === 0 || item.myBalance <= 0) continue;
    debtLines.push({
      id: `debt-${item.id}`,
      name: item.name,
      balanceToday: item.myBalance,
      fraction,
      rows: item.schedule.rows.map((row) => ({
        date: row.date,
        balance: row.balance,
        principal: row.principal + row.extra,
      })),
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
  const saved = getProjectionSettings();

  return {
    today,
    from,
    to,
    liquid: getLiquidBalance(),
    events,
    variable: getVariableSpending(today, debt.overview.items),
    debtLines,
    debts,
    receivables,
    capacity: dtiInputs(settings, debt.overview.items),
    scenarioInputs: {
      monthlyIncome: Number(settings.monthly_income || 0),
      debts: scenarioDebts,
      cards: [...accountsById.values()]
        .filter((account) => account.type === "credit_card")
        .map((account) => ({
          id: account.id,
          name: account.name,
          statementDay: account.statement_day ?? 15,
          paymentDay: account.payment_day ?? 5,
        })),
    },
    settings: saved.settings,
    settingsWarning: saved.warning,
  };
}

/* ------------------------------------------------------------------ */
/* Dashboard aggregate                                                 */
/* ------------------------------------------------------------------ */

export function getDashboardData(month: string) {
  const accounts = getAccounts();
  const liquid = accounts
    .filter((account) => ["cash", "bank", "savings"].includes(account.type))
    .reduce((sum, account) => sum + account.balance, 0);
  const debtAccounts = accounts
    .filter((account) => ["credit_card", "loan"].includes(account.type))
    .reduce((sum, account) => sum + Math.min(0, account.balance), 0);
  const summary = getMonthSummary(month);
  const cashflow = getCashflow(6, month);
  const categories = getCategorySpending(month);
  const budgets = getBudgets(month);
  const budgetTotals = getBudgetTotals(month);
  // Deudas y fuentes una sola vez: las comparten el plan y los próximos eventos.
  const base = planningBase();
  const { debt, settings } = base;
  const family = getFamilySummary();
  const upcoming = getUpcomingRecurring(month);
  const averages = getMonthlyAverages(3);
  const planning = getPlanningContext(base);
  const upcomingEvents = getUpcomingEvents(35, base.sources);
  const wishlist = getWishlistItems("planned");

  return {
    month,
    monthName: monthLabel(month),
    accounts,
    liquid,
    debtAccounts,
    summary,
    cashflow,
    categories,
    budgets,
    budgetTotals,
    debt,
    family,
    upcoming,
    averages,
    settings,
    planning,
    upcomingEvents,
    wishlist,
    projection: getProjectionData(base),
    capacity: dtiInputs(settings, debt.overview.items),
  };
}
