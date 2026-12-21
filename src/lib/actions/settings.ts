"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db, tx } from "@/lib/db";
import { getSettings, setSetting } from "@/lib/queries";
import { syncSalaryRules } from "@/lib/salary-rules";
import type { ActionResult } from "@/lib/types";

const ALLOWED_KEYS = new Set([
  "profile_name",
  "monthly_income",
  "dti_limit",
  "emergency_months",
  "salary_day",
  "salary_day_2",
  "salary_gross",
  "salary_health_pct",
  "salary_pension_pct",
  "salary_solidarity_pct",
  "salary_other_deductions",
  "salary_extra_annual",
  "salary_auxiliaries",
  "job_start_date",
  "tax_uvt",
  "tax_smmlv",
  "tax_income_uvt",
  "tax_assets_uvt",
  "tax_consumption_uvt",
  "tax_other_assets",
  "tax_deductions",
  "tax_salary_growth",
  "tax_uvt_growth",
  "telegram_chat_id",
  "currency",
  "locale",
  "onboarded",
]);

export async function updateSettings(
  input: Record<string, string>,
): Promise<ActionResult> {
  try {
    tx(() => {
      const previous = getSettings();
      for (const [key, value] of Object.entries(input)) {
        if (!ALLOWED_KEYS.has(key)) continue;
        setSetting(key, String(value));
      }
      syncSalaryRules(db, previous, getSettings());
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudieron guardar los ajustes" };
  }
}

export async function regenerateApiToken(): Promise<ActionResult<string>> {
  try {
    const token = randomBytes(24).toString("hex");
    setSetting("api_token", token);
    revalidatePath("/", "layout");
    return { ok: true, data: token };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo generar el token" };
  }
}

export async function markOnboarded(): Promise<ActionResult> {
  setSetting("onboarded", "1");
  revalidatePath("/", "layout");
  return { ok: true };
}
