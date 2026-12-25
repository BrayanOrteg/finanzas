-- Los pragmas los fija src/lib/db.ts por conexión: journal_mode no se puede
-- cambiar dentro de una transacción, y el esquema se arma dentro de una.

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'savings', 'credit_card', 'loan', 'investment')),
  initial_balance INTEGER NOT NULL DEFAULT 0,
  credit_limit INTEGER,
  statement_day INTEGER,
  payment_day INTEGER,
  color TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  -- Parte del saldo SIN MAPEAR de esta cuenta que no te corresponde.
  -- Se usa solo para no sumarla a tu deuda; el saldo del banco no cambia.
  unmodeled_other INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
  parent_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  color TEXT,
  icon TEXT,
  is_family INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_unique
  ON categories (name, kind, IFNULL(parent_id, 0));

CREATE TABLE IF NOT EXISTS family_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  relationship TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recurring_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  amount INTEGER NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  to_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'yearly')),
  interval_count INTEGER NOT NULL DEFAULT 1,
  day_of_month INTEGER,
  start_date TEXT NOT NULL,
  end_date TEXT,
  next_run TEXT NOT NULL,
  -- Ocurrencia que ya pagaste por fuera ("Ya pagué"): no se cuenta ni se
  -- registra. Es una fecha, no un mes; se limpia cuando la regla la pasa.
  skipped_on TEXT,
  -- Pausa por fechas: sin registrar ni contar entre estas dos (ambas incluidas).
  -- Sin fecha de fin, la pausa sigue hasta que la reactives.
  paused_from TEXT,
  paused_until TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  auto_post INTEGER NOT NULL DEFAULT 1,
  -- 1 = la plata se aparta y solo se descuenta cuando dices que la usaste.
  reserve INTEGER NOT NULL DEFAULT 0,
  -- Regla del sueldo que gestiona la app: el monto y el día salen de Ajustes.
  -- Su índice único se crea en migrate(): aquí fallaría en bases viejas.
  managed TEXT CHECK (managed IN ('salary', 'salary_2')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  to_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  family_member_id INTEGER REFERENCES family_members(id) ON DELETE SET NULL,
  scope TEXT NOT NULL DEFAULT 'personal' CHECK (scope IN ('personal', 'family')),
  -- 0 = movimiento informativo: ya está incluido en el saldo de la cuenta y
  -- no debe descontarse otra vez.
  counted INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '',
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'csv', 'telegram', 'recurring')),
  -- 'share' = abono de una deuda compartida: mueve el saldo de la cuenta pero
  -- no es ingreso ni gasto (no entra en los totales del mes).
  origin TEXT NOT NULL DEFAULT 'app',
  external_hash TEXT,
  recurring_id INTEGER REFERENCES recurring_rules(id) ON DELETE SET NULL,
  -- Lote de "pagar este corte": al borrar el lote se borran estos movimientos.
  payment_batch_id INTEGER REFERENCES debt_payment_batches(id) ON DELETE CASCADE,
  -- Abono de un préstamo familiar: al borrar el movimiento, el abono se deshace.
  family_entry_id INTEGER REFERENCES family_entries(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions (date);
CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions (account_id);
-- El saldo de una cuenta suma sus dos piernas; sin este índice la pierna
-- destino no puede usar índice y cada saldo escanea todos los movimientos.
CREATE INDEX IF NOT EXISTS idx_transactions_to_account ON transactions (to_account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions (category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_scope ON transactions (scope);
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_hash
  ON transactions (external_hash) WHERE external_hash IS NOT NULL;

-- Prima ya recibida: el semestre queda ligado al movimiento real. Mientras
-- exista, el calendario no la espera y los totales usan el monto del movimiento.
-- Si se borra el movimiento, la prima vuelve a esperarse.
CREATE TABLE IF NOT EXISTS prima_receipts (
  year INTEGER NOT NULL,
  half INTEGER NOT NULL CHECK (half IN (1, 2)),
  transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  PRIMARY KEY (year, half)
);

CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL DEFAULT 0,
  UNIQUE (month, category_id)
);

CREATE TABLE IF NOT EXISTS debts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('credit_card', 'personal_loan', 'mortgage', 'vehicle', 'student', 'family', 'other')),
  lender TEXT,
  principal INTEGER NOT NULL,
  annual_rate_ea REAL NOT NULL DEFAULT 0,
  term_months INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  payment_day INTEGER,
  -- Fecha de la primera cuota. Si es NULL se calcula del ciclo de la tarjeta
  -- o del día de pago. Ponerla a mano permite adelantar o aplazar el inicio.
  first_payment_date TEXT,
  monthly_payment INTEGER,
  extra_payment INTEGER NOT NULL DEFAULT 0,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  -- Cómo se cuenta esta deuda frente al saldo de la cuenta vinculada:
  -- 'auto' = manda el saldo de la cuenta si vive en una tarjeta/crédito,
  -- 'account' = el saldo de la cuenta ya incluye esta deuda,
  -- 'separate' = es una deuda aparte y suma por su cuenta.
  account_balance_mode TEXT NOT NULL DEFAULT 'auto',
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wishlist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  target_date TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'credit_card')),
  installments INTEGER NOT NULL DEFAULT 1,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'purchased', 'discarded')),
  notes TEXT,
  purchased_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  purchased_debt_id INTEGER REFERENCES debts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wishlist_status ON wishlist_items (status, target_date);

CREATE TABLE IF NOT EXISTS family_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES family_members(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('they_owe_me', 'i_owe_them')),
  amount INTEGER NOT NULL,
  paid_amount INTEGER NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  due_date TEXT,
  -- Cuenta y movimiento relacionados: permiten que la deuda familiar no se
  -- registre dos veces (una en el saldo de la cuenta y otra en el módulo).
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  counted_in_account INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'settled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_family_entries_member ON family_entries (member_id);

-- Deudas compartidas: parte de una deuda (o del saldo de una cuenta) que le
-- corresponde a otra persona. La obligación con el banco sigue siendo tuya;
-- esta parte se muestra como cuenta por cobrar en Familia.
CREATE TABLE IF NOT EXISTS debt_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  debt_id INTEGER REFERENCES debts(id) ON DELETE CASCADE,
  account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES family_members(id) ON DELETE CASCADE,
  -- Porcentaje del total de la deuda (para deudas).
  share_pct REAL,
  -- Monto fijo en centavos (para cuentas y para deudas con monto exacto).
  share_amount INTEGER,
  -- 'manual' = tú confirmas cada pago. 'auto' = al vencer cada cuota la app
  -- registra sola el pago en la tarjeta, solo desde auto_since (no da por pagado
  -- lo que ya estaba vencido). 'free' = sin cuotas: debe un total y abona cuando
  -- puede; el cronograma solo aporta los intereses y nada se marca vencido.
  pay_mode TEXT NOT NULL DEFAULT 'manual',
  auto_since TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((debt_id IS NOT NULL) <> (account_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_debt_shares_debt ON debt_shares (debt_id);
CREATE INDEX IF NOT EXISTS idx_debt_shares_account ON debt_shares (account_id);
CREATE INDEX IF NOT EXISTS idx_debt_shares_member ON debt_shares (member_id);

CREATE TABLE IF NOT EXISTS debt_share_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  share_id INTEGER NOT NULL REFERENCES debt_shares(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  -- Cuenta donde entró la plata: la tarjeta o una cuenta tuya.
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  -- 'direct' (a la tarjeta), 'account' (a una cuenta tuya), 'offset' (cruce de
  -- cuentas) o 'prior' (solo anotado). Ver finance/shares.ts.
  method TEXT NOT NULL DEFAULT 'direct',
  -- Cuota que cierra este pago; NULL = abono libre.
  due_date TEXT,
  -- Transferencia con la que tú pasaste esta plata a la tarjeta.
  card_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  -- Lote de "pagar corte" de versiones viejas, que adelantaba esta parte.
  batch_id INTEGER REFERENCES debt_payment_batches(id) ON DELETE CASCADE,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_debt_share_payments_share
  ON debt_share_payments (share_id);

-- Cuota que ya pagaste antes de que el tiempo la consuma. La clave es la
-- deuda + fecha de vencimiento: una cuota por deuda por fecha.
CREATE TABLE IF NOT EXISTS debt_payment_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  due_date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  from_account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Un pago por cuota: `paid_amount` es la plata que salió de tu bolsillo para
-- esa fila. Puede ser tu fracción (deuda compartida) o la cuota completa si
-- adelantaste la parte de otra persona. Varias filas por (deuda, fecha) si
-- pagaste en dos lotes: cada lote borra solo lo suyo al deshacerse.
CREATE TABLE IF NOT EXISTS debt_paid_marks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  debt_id INTEGER NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  due_date TEXT NOT NULL,
  batch_id INTEGER REFERENCES debt_payment_batches(id) ON DELETE CASCADE,
  paid_amount INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_debt_paid_marks_debt ON debt_paid_marks (debt_id);

PRAGMA user_version = 1;
