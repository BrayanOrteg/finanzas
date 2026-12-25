import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setToday } from "@/test/clock";
import { makeAccount, makeCard, makeDebt, makeMember } from "@/test/factories";
import { mockNextCache } from "@/test/next-cache";

mockNextCache();
const { db } = await import("@/lib/db");
const { getFamilyEntries, getLiquidBalance, getMemberDeletionImpacts } = await import("@/lib/queries");
const { deleteFamilyEntry, deleteFamilyMember, registerFamilyPayment, saveFamilyEntry } = await import(
  "@/lib/actions/family"
);
const { registerSharePayment, setDebtShares } = await import("@/lib/actions/debt-shares");

const LOAN = 100_000_000;
let account: number;
let member: number;

beforeEach(async () => {
  await resetDb();
  setToday("2026-12-20");
  account = makeAccount({ initial_balance: 500_000_000 });
  member = makeMember();
});

const loan = (extra: Partial<Parameters<typeof saveFamilyEntry>[0]> = {}) => ({
  memberId: member, direction: "they_owe_me" as const, amount: LOAN, date: "2026-01-10",
  accountId: account, countedInAccount: false, ...extra,
});
async function makeLoan(): Promise<number> {
  const saved = await saveFamilyEntry(loan());
  assert.ok(saved.ok && saved.data);
  await registerFamilyPayment({ entryId: saved.data, amount: 40_000_000, date: "2026-02-10", accountId: account });
  return saved.data;
}
const movements = () => Number((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n);

test("M-7: borrar un préstamo se lleva su movimiento y sus abonos, y lo avisa", async () => {
  const id = await makeLoan();
  const [entry] = getFamilyEntries();
  assert.equal(entry.linked_count, 2);
  assert.equal(entry.linked_total, -60_000_000);

  await deleteFamilyEntry(id);
  assert.equal(movements(), 0);
  assert.equal(getLiquidBalance(), 500_000_000);
});

test("M-7: también si el préstamo se marcó como ya incluido en la cuenta", async () => {
  // El desembolso no cuenta, pero el abono sí movió la cuenta: dejarlo la infla.
  const id = await makeLoan();
  await saveFamilyEntry(loan({ id, countedInAccount: true }));
  assert.equal(getFamilyEntries()[0].linked_total, 40_000_000);

  await deleteFamilyEntry(id);
  assert.equal(movements(), 0);
  assert.equal(getLiquidBalance(), 500_000_000);
});

test("M-7: borrar al familiar se lleva sus préstamos y sus abonos de deudas", async () => {
  await makeLoan();
  const debt = makeDebt({ account_id: makeCard() });
  await setDebtShares(debt, [{ memberId: member, pct: 50 }]);
  const share = db.prepare("SELECT id FROM debt_shares").get() as { id: number };
  const paid = await registerSharePayment({
    shareId: share.id, date: "2026-03-10", amount: 5_000_000, method: "account", accountId: account,
  });
  assert.equal(paid.ok, true);
  const before = getLiquidBalance();
  const impact = getMemberDeletionImpacts()[member];
  assert.deepEqual(impact, { count: 3, total: -55_000_000 });

  await deleteFamilyMember(member);
  assert.equal(movements(), 0);
  assert.equal(getLiquidBalance(), before - impact.total);
});

test("B-1: bajar el monto por debajo de lo abonado deja el préstamo saldado", async () => {
  const id = await makeLoan();
  await saveFamilyEntry(loan({ id, amount: 30_000_000 }));
  const [entry] = getFamilyEntries();
  assert.equal(entry.paid_amount, 30_000_000);
  assert.equal(entry.status, "settled");
});

test("B-6: si guardar el préstamo falla a mitad, no queda el movimiento suelto", async () => {
  db.exec("CREATE TEMP TRIGGER falla BEFORE INSERT ON family_entries BEGIN SELECT RAISE(ABORT, 'falla'); END");
  try {
    const log = console.error;
    console.error = () => {};
    const saved = await saveFamilyEntry(loan());
    console.error = log;
    assert.equal(saved.ok, false);
    assert.equal(movements(), 0);
  } finally {
    db.exec("DROP TRIGGER falla");
  }
});
