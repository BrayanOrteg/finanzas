import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { mockNextCache } from "@/test/next-cache";
import { setToday } from "@/test/clock";
import { makeAccount, makeCard, makeDebt, makeFamilyEntry, makeMember } from "@/test/factories";

mockNextCache();
const { db } = await import("@/lib/db");
const { saveProjectionSettings } = await import("@/lib/actions/projection");
const { getProjectionSettings, getProjectionData, setSetting } = await import("@/lib/queries");
const { PROJECTION_SETTINGS_KEY } = await import("@/lib/projection-settings");

beforeEach(async () => {
  await resetDb();
  setToday("2026-12-20");
  makeAccount({ initial_balance: 100_000_000 });
});

const firstCategory = () =>
  Number((db.prepare("SELECT id FROM categories ORDER BY id LIMIT 1").get() as { id: number }).id);

test("guarda los ajustes del variable y se leen igual", async () => {
  const categoryId = firstCategory();
  const result = await saveProjectionSettings({
    variable: { globalPct: 5, byCategory: [{ categoryId, monthly: 30_000_000 }] },
  });
  assert.deepEqual(result, { ok: true });
  const { settings, warning } = getProjectionSettings();
  assert.equal(warning, null);
  assert.deepEqual(settings, {
    variable: { globalPct: 5, byCategory: [{ categoryId, monthly: 30_000_000 }] },
    scenarios: [],
  });
  assert.deepEqual(getProjectionData().settings, settings);
});

test("zod rechaza ajustes y escenarios inválidos sin tocar lo guardado", async () => {
  const invalid = [
    { variable: { globalPct: -150, byCategory: [] } },
    { variable: { globalPct: 0, byCategory: [{ categoryId: 1, monthly: -5 }] } },
    { variable: { globalPct: 0, byCategory: [{ categoryId: 1, monthly: 5 }, { categoryId: 1, monthly: 6 }] } },
    { scenarios: [{ id: "a", type: "oneoff", month: "2027-13", amount: 5, name: "x", direction: "out" }] },
    { scenarios: [{ id: "a", type: "loan", amount: 0, rateEa: 20, termMonths: 12, month: "2027-01", paymentDay: 5 }] },
    { scenarios: [{ id: "a", type: "desconocido" }] },
  ];
  for (const input of invalid) {
    const result = await saveProjectionSettings(input as never);
    assert.deepEqual(result, { ok: false, error: "Datos inválidos" }, JSON.stringify(input));
  }
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM settings WHERE key = ?").get(PROJECTION_SETTINGS_KEY) as { n: number }).n,
    0,
  );
});

test("un JSON dañado vuelve a los valores por defecto con aviso", () => {
  for (const raw of ["{no es json", JSON.stringify({ variable: { globalPct: "mucho" } })]) {
    setSetting(PROJECTION_SETTINGS_KEY, raw);
    const { settings, warning } = getProjectionSettings();
    assert.deepEqual(settings, { variable: { globalPct: 0, byCategory: [] }, scenarios: [] });
    assert.match(warning ?? "", /no se pudieron leer/);
  }
  // La página sigue funcionando y muestra el aviso.
  assert.match(getProjectionData().settingsWarning ?? "", /no se pudieron leer/);
});

test("las referencias a datos que ya no existen se descartan al leer", async () => {
  const categoryId = firstCategory();
  const card = makeCard();
  const debt = makeDebt({ name: "Moto" });
  const member = makeMember();
  const entry = makeFamilyEntry({ member_id: member, direction: "they_owe_me" });
  const result = await saveProjectionSettings({
    variable: {
      globalPct: 0,
      byCategory: [
        { categoryId, monthly: 1 },
        { categoryId: 0, monthly: 2 },
        { categoryId: 999_999, monthly: 3 },
      ],
    },
    scenarios: [
      { id: "1", type: "extra_payment", debtId: debt, monthly: 10 },
      { id: "2", type: "card_purchase", amount: 10, cardId: card, installments: 3, month: "2027-01", rateEa: null },
      { id: "3", type: "receivable", familyEntryId: entry, amount: null, month: "2027-02", allDated: false },
      { id: "4", type: "oneoff", month: "2027-03", amount: 10, name: "Bono", direction: "in" },
    ],
  });
  assert.equal(result.ok, true);
  // La categoría inexistente ya se ignora; lo demás todavía existe.
  assert.equal(getProjectionSettings().warning, "Se ignoró 1 ajuste que apuntaba a datos que ya no existen.");

  db.prepare("UPDATE debts SET active = 0 WHERE id = ?").run(debt);
  db.prepare("UPDATE accounts SET archived = 1 WHERE id = ?").run(card);
  db.prepare("UPDATE family_entries SET status = 'settled' WHERE id = ?").run(entry);

  const { settings, warning } = getProjectionSettings();
  assert.deepEqual(
    settings.variable.byCategory.map((item) => item.categoryId),
    [categoryId, 0],
  );
  assert.deepEqual(settings.scenarios.map((item) => item.id), ["4"]);
  assert.equal(warning, "Se ignoraron 4 ajustes que apuntaban a datos que ya no existen.");
});

test("escenarios: rechaza meses pasados, datos incompletos y dos abonos a la misma deuda", async () => {
  const debt = makeDebt({ name: "Carro" });
  const cases: Array<[string, unknown]> = [
    ["mes pasado", { id: "a", type: "oneoff", month: "2026-11", amount: 5, name: "x", direction: "out" }],
    ["devolución antes del préstamo", { id: "a", type: "lend", amount: 5, month: "2027-03", repayMonth: "2027-02", installments: 1 }],
    ["cobro sin mes", { id: "a", type: "receivable", familyEntryId: null, amount: 5, month: null, allDated: false }],
  ];
  for (const [label, scenario] of cases) {
    const result = await saveProjectionSettings({ scenarios: [scenario] } as never);
    assert.equal(result.ok, false, label);
  }
  const twice = await saveProjectionSettings({
    scenarios: [
      { id: "a", type: "extra_payment", debtId: debt, monthly: 10 },
      { id: "b", type: "extra_payment", debtId: debt, monthly: 20 },
    ],
  });
  assert.equal(twice.ok, false);
});

test("un escenario ya guardado se puede activar o desactivar aunque su mes ya pasó", async () => {
  const scenario = { id: "a", active: true, type: "oneoff" as const, month: "2026-12", amount: 5, name: "x", direction: "out" as const };
  assert.equal((await saveProjectionSettings({ scenarios: [scenario] })).ok, true);
  setToday("2027-02-10");
  assert.equal((await saveProjectionSettings({ scenarios: [{ ...scenario, active: false }] })).ok, true);
  const edited = await saveProjectionSettings({ scenarios: [{ ...scenario, amount: 6 }] });
  assert.deepEqual(edited, { ok: false, error: "Un escenario no puede empezar en un mes que ya pasó" });
});

test("escenarios con nombre y color: se guardan, un color inválido se rechaza y renombrar uno viejo se permite", async () => {
  const scenario = {
    id: "a",
    active: true,
    title: "Moto nueva",
    color: "#4f8fd6",
    type: "loan" as const,
    amount: 5,
    rateEa: 20,
    termMonths: 12,
    month: "2026-12",
    paymentDay: 5,
  };
  assert.equal((await saveProjectionSettings({ scenarios: [scenario] })).ok, true);
  assert.deepEqual(getProjectionSettings().settings.scenarios[0], scenario);
  assert.equal((await saveProjectionSettings({ scenarios: [{ ...scenario, color: "azul" }] })).ok, false);
  assert.equal((await saveProjectionSettings({ scenarios: [{ ...scenario, title: "x".repeat(41) }] })).ok, false);
  setToday("2027-03-01");
  assert.equal(
    (await saveProjectionSettings({ scenarios: [{ ...scenario, title: "Moto", color: "#b46cd6" }] })).ok,
    true,
  );
});
