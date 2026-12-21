/** Filas mínimas para armar un caso. Cada una inserta y devuelve el id. */
import "@/test/db"; // Primero: define la base temporal antes de abrir la conexión.
import type { SQLInputValue } from "node:sqlite";
import { db, lastId } from "@/lib/db";
import { setSetting } from "@/lib/queries";

type Row = Record<string, SQLInputValue>;

function insert(table: string, row: Row): number {
  const columns = Object.keys(row);
  const placeholders = columns.map(() => "?").join(", ");
  return lastId(
    db
      .prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`)
      .run(...Object.values(row)),
  );
}

export function makeAccount(row: Row = {}): number {
  return insert("accounts", { name: "Cuenta", type: "bank", ...row });
}

export function makeCard(row: Row = {}): number {
  return insert("accounts", {
    name: "Tarjeta",
    type: "credit_card",
    credit_limit: 1_000_000_000,
    statement_day: 14,
    payment_day: 4,
    ...row,
  });
}

export function makeDebt(row: Row = {}): number {
  return insert("debts", {
    name: "Deuda",
    type: "personal_loan",
    principal: 120_000_000,
    term_months: 12,
    start_date: "2026-01-01",
    ...row,
  });
}

export function makeMember(row: Row = {}): number {
  return insert("family_members", { name: "Familiar", ...row });
}

export function makeFamilyEntry(row: Row & { member_id: number }): number {
  return insert("family_entries", {
    direction: "they_owe_me",
    amount: 100_000_000,
    date: "2026-01-01",
    ...row,
  });
}

export function makeRule(row: Row & { account_id: number }): number {
  const start = row.start_date ?? "2026-01-01";
  return insert("recurring_rules", {
    name: "Regla",
    type: "expense",
    amount: 10_000_000,
    frequency: "monthly",
    start_date: start,
    next_run: start,
    ...row,
  });
}

export function setSettings(values: Record<string, string>): void {
  for (const [key, value] of Object.entries(values)) setSetting(key, value);
}
