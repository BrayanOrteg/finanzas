import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { makeAccount } from "@/test/factories";
import { mockNextCache } from "@/test/next-cache";

mockNextCache();
const { db } = await import("@/lib/db");
const { importTransactions } = await import("@/lib/actions/transactions");

let account: number;
beforeEach(async () => {
  await resetDb();
  account = makeAccount();
});

const rows = [{ date: "2026-12-01", type: "expense" as const, amount: 1_000, description: "Café" }];
const count = () => Number((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n);

test("B-13: una categoría o una cuenta que no existe da un error concreto", async () => {
  assert.deepEqual(await importTransactions({ accountId: account, categoryId: 999, rows }), {
    ok: false, error: "La categoría no existe",
  });
  assert.deepEqual(await importTransactions({ accountId: 999, rows }), {
    ok: false, error: "La cuenta no existe o está archivada",
  });
  const archived = makeAccount({ name: "Vieja", archived: 1 });
  assert.equal((await importTransactions({ accountId: archived, rows })).ok, false);
  assert.equal(count(), 0);
});

test("una fila importada dos veces cuenta como duplicado", async () => {
  assert.deepEqual(await importTransactions({ accountId: account, rows }), { ok: true, data: { inserted: 1, skipped: 0 } });
  assert.deepEqual(await importTransactions({ accountId: account, rows }), { ok: true, data: { inserted: 0, skipped: 1 } });
});
