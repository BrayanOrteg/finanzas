import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { makeAccount, makeMember } from "@/test/factories";

const { db } = await import("@/lib/db");
const { getSetting } = await import("@/lib/queries");
const exportRoute = await import("@/app/api/export/route");
const transactionsRoute = await import("@/app/api/transactions/route");

let account: number;
beforeEach(async () => {
  await resetDb();
  account = makeAccount();
});

const auth = () => ({ authorization: `Bearer ${getSetting("api_token")}` });
const post = (body: Record<string, unknown>) =>
  transactionsRoute.POST(
    new Request("http://localhost/api/transactions", {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
const count = () => Number((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n);

test("M-4: el export trae todas las tablas y no lleva secretos", async () => {
  const response = await exportRoute.GET(new Request("http://localhost/api/export", { headers: auth() }));
  const { tables } = (await response.json()) as { tables: Record<string, Array<{ key?: string }>> };
  const all = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map((row) => row.name);
  assert.deepEqual(Object.keys(tables).sort(), all.sort());
  for (const name of ["wishlist_items", "debt_shares", "debt_share_payments", "debt_paid_marks", "prima_receipts"]) {
    assert.ok(name in tables, name);
  }
  const keys = tables.settings.map((row) => row.key);
  assert.ok(keys.includes("monthly_income"));
  for (const secret of ["api_token", "telegram_offset", "migration_payment_dates"]) {
    assert.ok(!keys.includes(secret), secret);
  }
});

test("B-12: un id que no existe responde 400 y no guarda nada", async () => {
  for (const body of [
    { type: "expense", amount: "1000", accountId: 999 },
    { type: "transfer", amount: "1000", accountId: account, toAccountId: 999 },
    { type: "expense", amount: "1000", scope: "family", familyMemberId: 999 },
  ]) {
    const response = await post(body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.ok(((await response.json()) as { error: string }).error);
  }
  assert.equal(count(), 0);
});

test("con ids válidos se guarda en la cuenta pedida", async () => {
  const other = makeAccount({ name: "Otra" });
  const member = makeMember();
  const response = await post({ type: "expense", amount: "1000", accountId: other, scope: "family", familyMemberId: member });
  assert.equal(response.status, 201);
  assert.deepEqual(
    { ...db.prepare("SELECT account_id, family_member_id FROM transactions").get() },
    { account_id: other, family_member_id: member },
  );
});
