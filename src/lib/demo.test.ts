import { resetDb } from "@/test/db";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setSettings } from "@/test/factories";

const { db } = await import("@/lib/db");
const { getSetting } = await import("@/lib/queries");
const { clearAllData, loadDemoData } = await import("@/lib/demo");

beforeEach(resetDb);

test("B-11: borrar todo deja el perfil en cero y conserva el token", () => {
  setSettings({
    job_start_date: "2020-01-01", salary_auxiliaries: "10000000", salary_day: "15", salary_day_2: "30",
    telegram_offset: "77", dti_limit: "40",
  });
  const token = getSetting("api_token");
  clearAllData();
  assert.deepEqual(
    ["job_start_date", "salary_auxiliaries", "salary_day", "salary_day_2", "telegram_offset"].map((key) => getSetting(key)),
    ["", "0", "30", "", "0"],
  );
  assert.equal(getSetting("api_token"), token);
  assert.equal(getSetting("dti_limit"), "40", "tus límites se conservan");
});

test("la demo deja una sola regla de sueldo", () => {
  loadDemoData();
  const salary = db.prepare("SELECT managed FROM recurring_rules WHERE managed IS NOT NULL").all();
  assert.equal(salary.length, 1);
});
