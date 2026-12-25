export type AccountType =
  | "cash"
  | "bank"
  | "savings"
  | "credit_card"
  | "loan"
  | "investment";

export type Account = {
  id: number;
  name: string;
  type: AccountType;
  initial_balance: number;
  credit_limit: number | null;
  statement_day: number | null;
  payment_day: number | null;
  color: string | null;
  archived: number;
  /** Parte del saldo sin mapear que no te corresponde (no afecta tu deuda). */
  unmodeled_other: number;
  created_at: string;
  balance: number;
};

export type CategoryKind = "income" | "expense";

export type Category = {
  id: number;
  name: string;
  kind: CategoryKind;
  parent_id: number | null;
  color: string | null;
  icon: string | null;
  is_family: number;
  archived: number;
};

export type TransactionType = "income" | "expense" | "transfer";

export type Transaction = {
  id: number;
  date: string;
  type: TransactionType;
  amount: number;
  account_id: number;
  to_account_id: number | null;
  category_id: number | null;
  family_member_id: number | null;
  scope: "personal" | "family";
  /** 0 = informativo: ya está incluido en el saldo de la cuenta. */
  counted: number;
  /** 'share' = abono de deuda compartida (no es ingreso ni gasto). */
  origin: string;
  description: string;
  notes: string | null;
  source: "manual" | "csv" | "telegram" | "recurring";
  external_hash: string | null;
  recurring_id: number | null;
  created_at: string;
  account_name?: string;
  to_account_name?: string;
  category_name?: string;
  category_color?: string;
  category_icon?: string;
  family_member_name?: string;
};

export type DebtType =
  | "credit_card"
  | "personal_loan"
  | "mortgage"
  | "vehicle"
  | "student"
  | "family"
  | "other";

export type Debt = {
  id: number;
  name: string;
  type: DebtType;
  lender: string | null;
  principal: number;
  annual_rate_ea: number;
  term_months: number;
  start_date: string;
  payment_day: number | null;
  /** Fecha de la primera cuota (si es NULL se calcula). */
  first_payment_date: string | null;
  monthly_payment: number | null;
  extra_payment: number;
  account_id: number | null;
  /**
   * Cómo se cuenta esta deuda frente al saldo de la cuenta vinculada:
   * auto = manda el saldo de la cuenta, account = ya está dentro de la cuenta,
   * separate = es una deuda aparte.
   */
  account_balance_mode: "auto" | "account" | "separate";
  notes: string | null;
  active: number;
  created_at: string;
};

export type Budget = {
  id: number;
  month: string;
  category_id: number;
  amount: number;
  category_name?: string;
  category_color?: string;
  category_icon?: string;
  spent?: number;
};

export type FamilyMember = {
  id: number;
  name: string;
  relationship: string | null;
  created_at: string;
  they_owe_me?: number;
  i_owe_them?: number;
  net?: number;
  /** Pendiente de deudas compartidas (derivado de debt_shares). */
  shared_pending?: number;
};

export type DebtSharePayment = {
  id: number;
  share_id: number;
  date: string;
  amount: number;
  account_id: number | null;
  transaction_id: number | null;
  method: "direct" | "account" | "offset" | "prior";
  /** Cuota que cierra este pago; null = abono libre. */
  due_date: string | null;
  /** Transferencia con la que pasaste esta plata a la tarjeta. */
  card_transaction_id: number | null;
  batch_id: number | null;
  notes: string | null;
  created_at: string;
  account_name?: string | null;
};

export type DebtShare = {
  id: number;
  debt_id: number | null;
  account_id: number | null;
  member_id: number;
  share_pct: number | null;
  share_amount: number | null;
  /** 'auto' = se registra sola al vencer; 'free' = sin cuotas, abona libre. */
  pay_mode: "manual" | "auto" | "free";
  auto_since: string | null;
  created_at: string;
  member_name?: string;
  /** Total que le corresponde (incluye intereses en deudas). */
  total?: number;
  paid?: number;
  pending?: number;
  /** Pendiente que ya está en el saldo del banco (sin intereses futuros). */
  principalPending?: number;
  payments?: DebtSharePayment[];
  debt_name?: string;
  /** Cuenta de la deuda (la tarjeta donde vive), si aplica. */
  debt_account_id?: number | null;
  /** Tarjeta o crédito que baja cuando se paga esta parte (null = no hay). */
  card_id?: number | null;
  card_name?: string | null;
  /** Cuotas que la persona aún no paga, de la más vieja a la más nueva. */
  openInstallments?: Array<{ date: string; amount: number }>;
  /** Suma de las que ya vencieron. */
  overdue?: number;
  account_name?: string;
};

export type FamilyEntry = {
  id: number;
  member_id: number;
  direction: "they_owe_me" | "i_owe_them";
  amount: number;
  paid_amount: number;
  date: string;
  due_date: string | null;
  account_id: number | null;
  transaction_id: number | null;
  /** 1 = el movimiento ya está registrado en la cuenta vinculada. */
  counted_in_account: number;
  description: string;
  status: "pending" | "partial" | "settled";
  created_at: string;
  member_name?: string;
  account_name?: string;
  transaction_description?: string | null;
  transaction_date?: string | null;
  transaction_amount?: number | null;
  transaction_counted?: number | null;
  /** Movimientos que se borran con este registro. */
  linked_count?: number;
  /** Lo que esos movimientos suman hoy a tus cuentas líquidas (con signo). */
  linked_total?: number;
};

/** Qué se lleva por delante borrar un familiar o un registro. */
export type DeletionImpact = { count: number; total: number };

export type RecurringRule = {
  id: number;
  name: string;
  type: TransactionType;
  amount: number;
  account_id: number;
  to_account_id: number | null;
  category_id: number | null;
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  interval_count: number;
  day_of_month: number | null;
  start_date: string;
  end_date: string | null;
  next_run: string;
  /** Ocurrencia marcada con "Ya pagué" (no se cuenta ni se registra). */
  skipped_on: string | null;
  /** Pausa por fechas; sin `paused_until`, sigue hasta reactivarla. */
  paused_from: string | null;
  paused_until: string | null;
  active: number;
  auto_post: number;
  /** 1 = se aparta y solo se descuenta cuando se usa (ver finance/reserves). */
  reserve: number;
  /** Regla del sueldo: la app la sincroniza con Ajustes (ver salary-rules). */
  managed: "salary" | "salary_2" | null;
  created_at: string;
  account_name?: string;
  category_name?: string;
  category_color?: string;
};

export type Settings = Record<string, string>;

export type WishlistMethod = "cash" | "credit_card";
export type WishlistPriority = "low" | "medium" | "high";
export type WishlistStatus = "planned" | "purchased" | "discarded";

export type WishlistItem = {
  id: number;
  name: string;
  amount: number;
  target_date: string | null;
  category_id: number | null;
  account_id: number | null;
  payment_method: WishlistMethod;
  installments: number;
  priority: WishlistPriority;
  status: WishlistStatus;
  notes: string | null;
  purchased_transaction_id: number | null;
  /** Deuda creada al registrar la compra (solo si fue con tarjeta). */
  purchased_debt_id: number | null;
  created_at: string;
  category_name?: string;
  category_color?: string;
  category_icon?: string;
  account_name?: string;
  statement_day?: number | null;
  payment_day?: number | null;
  credit_limit?: number | null;
};

export type ActionResult<T = undefined> =
  | { ok: true; data?: T }
  | { ok: false; error: string };
