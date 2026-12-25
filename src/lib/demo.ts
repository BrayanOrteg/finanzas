import { db, tx } from "./db";
import { debtMetrics, getAccounts } from "./queries";
import { addMonthsToKey, nowMonthKey, todayISO } from "./finance/dates";
import { ADOPTION_NOTICE_KEY, SYNC_PAUSED_KEY } from "./salary-rules";
import type { Debt } from "./types";

function iso(month: string, day: number): string {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

function categoryId(name: string, kind: "income" | "expense"): number {
  const row = db
    .prepare("SELECT id FROM categories WHERE name = ? AND kind = ?")
    .get(name, kind) as { id: number } | undefined;
  if (!row) throw new Error(`Categoría no encontrada: ${name}`);
  return row.id;
}

export function clearAllData() {
  tx(() => {
    db.exec("DELETE FROM prima_receipts");
    db.exec("DELETE FROM transactions");
    db.exec("DELETE FROM recurring_rules");
    db.exec("DELETE FROM budgets");
    db.exec("DELETE FROM debt_share_payments");
    db.exec("DELETE FROM debt_shares");
    db.exec("DELETE FROM debts");
    db.exec("DELETE FROM wishlist_items");
    db.exec("DELETE FROM family_entries");
    db.exec("DELETE FROM family_members");
    db.exec("DELETE FROM accounts");

    // El perfil y los parámetros personales también vuelven a cero para que
    // puedas empezar con tus propios datos. Se conservan los valores de ley
    // (UVT, topes), tus límites (endeudamiento, meses de emergencia) y el token
    // de la API, para no romper el bot ni los atajos que ya lo usan.
    const resets: Record<string, string> = {
      onboarded: "0",
      profile_name: "",
      monthly_income: "0",
      salary_gross: "0",
      salary_health_pct: "4",
      salary_pension_pct: "4",
      salary_solidarity_pct: "auto",
      salary_other_deductions: "0",
      salary_extra_annual: "0",
      tax_other_assets: "0",
      tax_deductions: "0",
      job_start_date: "",
      salary_auxiliaries: "0",
      salary_day: "30",
      salary_day_2: "",
      telegram_offset: "0",
      [ADOPTION_NOTICE_KEY]: "",
      [SYNC_PAUSED_KEY]: "",
    };
    const update = db.prepare("UPDATE settings SET value = ? WHERE key = ?");
    for (const [key, value] of Object.entries(resets)) {
      update.run(value, key);
    }
  });
}

export function loadDemoData() {
  clearAllData();
  const current = nowMonthKey();
  const months = Array.from({ length: 6 }, (_, index) => addMonthsToKey(current, index - 5));

  tx(() => {
    const insertAccount = db.prepare(
      `INSERT INTO accounts (name, type, initial_balance, credit_limit, statement_day, payment_day, color)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const cash = Number(
      insertAccount.run("Efectivo", "cash", 25_000_000, null, null, null, "#34d399")
        .lastInsertRowid,
    );
    const bank = Number(
      insertAccount.run("Bancolombia", "bank", 385_000_000, null, null, null, "#fbbf24")
        .lastInsertRowid,
    );
    const savings = Number(
      insertAccount.run("Nu Ahorros", "savings", 240_000_000, null, null, null, "#a78bfa")
        .lastInsertRowid,
    );
    const visa = Number(
      insertAccount.run(
        "Visa Platinum",
        "credit_card",
        -185_000_000,
        800_000_000,
        20,
        15,
        "#60a5fa",
      ).lastInsertRowid,
    );
    const vehicleLoan = Number(
      insertAccount.run(
        "Crédito vehículo",
        "loan",
        -1_150_000_000,
        null,
        10,
        15,
        "#fb7185",
      ).lastInsertRowid,
    );

    const insertTx = db.prepare(
      `INSERT INTO transactions
        (date, type, amount, account_id, to_account_id, category_id, family_member_id, scope, description, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')`,
    );

    const salario = categoryId("Salario", "income");
    const honorarios = categoryId("Honorarios", "income");
    const vivienda = categoryId("Vivienda", "expense");
    const servicios = categoryId("Servicios", "expense");
    const mercado = categoryId("Mercado", "expense");
    const restaurantes = categoryId("Restaurantes", "expense");
    const transporte = categoryId("Transporte", "expense");
    const salud = categoryId("Salud", "expense");
    const ocio = categoryId("Ocio", "expense");
    const suscripciones = categoryId("Suscripciones", "expense");
    const compras = categoryId("Compras", "expense");
    const familia = categoryId("Familia", "expense");
    const deudas = categoryId("Deudas", "expense");

    const members = db.prepare("INSERT INTO family_members (name, relationship) VALUES (?, ?)");
    const mama = Number(members.run("Mamá", "Madre").lastInsertRowid);
    const hermano = Number(members.run("Hermano", "Hermano").lastInsertRowid);
    const prima = Number(members.run("Prima", "Prima").lastInsertRowid);

    months.forEach((month, index) => {
      const variation = index * 37_500;
      insertTx.run(iso(month, 30), "income", 650_000_000 + variation, bank, null, salario, null, "personal", "Salario mensual");
      if (index % 2 === 1) {
        insertTx.run(iso(month, 18), "income", 120_000_000 + index * 15_000_000, bank, null, honorarios, null, "personal", "Proyecto freelance");
      }
      insertTx.run(iso(month, 5), "expense", 140_000_000, bank, null, vivienda, null, "personal", "Arriendo apartamento");
      insertTx.run(iso(month, 9), "expense", 32_000_000 + index * 1_200_000, bank, null, servicios, null, "personal", "Luz, agua y gas");
      insertTx.run(iso(month, 11), "expense", 12_000_000, bank, null, servicios, null, "personal", "Internet fibra");
      insertTx.run(iso(month, 8), "expense", 65_000_000, bank, null, mercado, null, "personal", "Mercado quincena");
      insertTx.run(iso(month, 22), "expense", 42_000_000 + index * 800_000, bank, null, mercado, null, "personal", "Mercado quincena");
      insertTx.run(iso(month, 14), "expense", 18_000_000, visa, null, restaurantes, null, "personal", "Restaurantes");
      insertTx.run(iso(month, 27), "expense", 22_000_000, visa, null, restaurantes, null, "personal", "Domicilios");
      insertTx.run(iso(month, 6), "expense", 25_000_000, bank, null, transporte, null, "personal", "Gasolina y transporte");
      insertTx.run(iso(month, 19), "expense", 12_000_000, bank, null, salud, null, "personal", "Medicamentos");
      insertTx.run(iso(month, 21), "expense", 20_000_000 + index * 2_000_000, visa, null, ocio, null, "personal", "Salidas y cine");
      insertTx.run(iso(month, 12), "expense", 8_990_000, visa, null, suscripciones, null, "personal", "Netflix, Spotify, iCloud");
      if (index % 2 === 0) {
        insertTx.run(iso(month, 24), "expense", 15_000_000, visa, null, compras, null, "personal", "Compras varias");
      }
      insertTx.run(iso(month, 16), "expense", 25_000_000, bank, null, familia, mama, "family", "Apoyo a mamá");

      // Pago de deudas
      insertTx.run(iso(month, 15), "transfer", 15_000_000, bank, visa, null, null, "personal", "Pago tarjeta Visa");
      insertTx.run(iso(month, 15), "transfer", 62_000_000, bank, vehicleLoan, null, null, "personal", "Cuota crédito vehículo");
      insertTx.run(iso(month, 25), "transfer", 50_000_000, bank, savings, null, null, "personal", "Ahorro programado");
    });

    // Un par de gastos del mes actual con la tarjeta para dar vida al dashboard
    insertTx.run(iso(current, 2), "expense", 35_000_000, visa, null, deudas, null, "personal", "Intereses tarjeta");

    const insertBudget = db.prepare(
      "INSERT INTO budgets (month, category_id, amount) VALUES (?, ?, ?)",
    );
    const budgetPlan: Array<[number, number]> = [
      [vivienda, 150_000_000],
      [mercado, 120_000_000],
      [restaurantes, 40_000_000],
      [transporte, 35_000_000],
      [servicios, 45_000_000],
      [ocio, 30_000_000],
      [suscripciones, 12_000_000],
      [compras, 25_000_000],
      [familia, 30_000_000],
    ];
    for (const [category, amount] of budgetPlan) {
      insertBudget.run(current, category, amount);
    }

    const insertDebt = db.prepare(
      `INSERT INTO debts
        (name, type, lender, principal, annual_rate_ea, term_months, start_date, monthly_payment, extra_payment, account_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertDebt.run(
      "Tarjeta Visa Platinum",
      "credit_card",
      "Bancolombia",
      350_000_000,
      28.5,
      36,
      iso(addMonthsToKey(current, -10), 20),
      15_000_000,
      0,
      visa,
      "Tarjeta de consumo principal",
    );
    insertDebt.run(
      "Crédito vehículo",
      "vehicle",
      "Banco de Bogotá",
      1_800_000_000,
      16.2,
      60,
      iso(addMonthsToKey(current, -14), 15),
      62_000_000,
      0,
      vehicleLoan,
      "Mazda 2 2023",
    );
    insertDebt.run(
      "Crédito personal",
      "personal_loan",
      "Nu",
      250_000_000,
      22,
      24,
      iso(addMonthsToKey(current, -4), 10),
      14_000_000,
      0,
      null,
      "Libre inversión",
    );

    // El saldo de una tarjeta o crédito debe ser lo que se debe allí. Si el
    // ejemplo pone otro número, la app avisa (con razón) que los planes no
    // cuadran con el saldo y los datos de ejemplo parecen rotos. Se calcula con
    // la misma función de la app, así el ejemplo nunca se desalinea en el tiempo.
    const balanceOf = db.prepare(
      "UPDATE accounts SET initial_balance = ? WHERE id = ?",
    );
    const computed = getAccounts(true);
    const perAccount = new Map<number, number>();
    for (const row of db
      .prepare("SELECT * FROM debts WHERE account_id IS NOT NULL")
      .all() as unknown as Debt[]) {
      const metrics = debtMetrics(row, todayISO());
      perAccount.set(
        row.account_id as number,
        (perAccount.get(row.account_id as number) ?? 0) + metrics.currentBalance,
      );
    }
    for (const [accountId, total] of perAccount) {
      const account = computed.find((item) => item.id === accountId);
      if (!account) continue;
      // El saldo que ve la app es initial_balance + movimientos, así que se
      // ajusta el inicial por la diferencia, no se pisa.
      const desired = -Math.round(total);
      balanceOf.run(account.initial_balance + (desired - account.balance), accountId);
    }

    const insertEntry = db.prepare(
      `INSERT INTO family_entries (member_id, direction, amount, paid_amount, date, due_date, description, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertEntry.run(mama, "they_owe_me", 80_000_000, 0, iso(addMonthsToKey(current, -2), 12), null, "Préstamo para arreglo de casa", "pending");
    insertEntry.run(hermano, "i_owe_them", 35_000_000, 0, iso(addMonthsToKey(current, -1), 8), iso(addMonthsToKey(current, 1), 8), "Me prestó para la moto", "pending");
    insertEntry.run(prima, "they_owe_me", 20_000_000, 5_000_000, iso(addMonthsToKey(current, -3), 3), null, "Le presté para el viaje", "partial");

    const insertRule = db.prepare(
      `INSERT INTO recurring_rules
        (name, type, amount, account_id, to_account_id, category_id, frequency, interval_count, day_of_month, start_date, next_run, active, auto_post, managed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
    );
    const nextRun = (day: number) => {
      const candidate = iso(current, day);
      const today = todayISO();
      return candidate >= today ? candidate : iso(addMonthsToKey(current, 1), day);
    };
    // El monto y el día son los de los ajustes de abajo: así manda la app.
    insertRule.run("Salario", "income", 773_500_000, bank, null, salario, "monthly", 1, 30, iso(current, 30), nextRun(30), "salary");
    insertRule.run("Arriendo", "expense", 140_000_000, bank, null, vivienda, "monthly", 1, 5, iso(current, 5), nextRun(5), null);
    insertRule.run("Internet", "expense", 12_000_000, bank, null, servicios, "monthly", 1, 11, iso(current, 11), nextRun(11), null);
    insertRule.run("Netflix + Spotify", "expense", 8_990_000, visa, null, suscripciones, "monthly", 1, 12, iso(current, 12), nextRun(12), null);
    insertRule.run("Cuota vehículo", "transfer", 62_000_000, bank, vehicleLoan, null, "monthly", 1, 15, iso(current, 15), nextRun(15), null);

    db.prepare("UPDATE settings SET value = ? WHERE key = 'profile_name'").run("Tú");
    db.prepare("UPDATE settings SET value = ? WHERE key = 'monthly_income'").run("773500000");
    db.prepare("UPDATE settings SET value = '30' WHERE key = 'salary_day'").run();
    db.prepare("UPDATE settings SET value = '' WHERE key = 'salary_day_2'").run();
    db.prepare("UPDATE settings SET value = '2024-02-01' WHERE key = 'job_start_date'").run();
    db.prepare("UPDATE settings SET value = ? WHERE key = 'salary_gross'").run("850000000");
    db.prepare("UPDATE settings SET value = ? WHERE key = 'salary_extra_annual'").run("850000000");
    db.prepare("UPDATE settings SET value = ? WHERE key = 'dti_limit'").run("30");
    db.prepare("UPDATE settings SET value = '1' WHERE key = 'onboarded'").run();
  });
}
