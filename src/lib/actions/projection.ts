"use server";

import { revalidatePath } from "next/cache";
import { nowMonthKey } from "@/lib/finance/dates";
import { getProjectionSettings, setSetting } from "@/lib/queries";
import {
  PROJECTION_SETTINGS_KEY,
  projectionSettingsSchema,
  scenarioMonths,
  type ProjectionScenario,
  type ProjectionSettingsInput,
} from "@/lib/projection-settings";
import type { ActionResult } from "@/lib/types";

/**
 * Guarda los ajustes del gasto variable y los escenarios. Va aparte de
 * `updateSettings`: es un JSON con su propio esquema. Si se guarda desde dos
 * equipos, gana el último.
 */
export async function saveProjectionSettings(input: ProjectionSettingsInput): Promise<ActionResult> {
  const parsed = projectionSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Datos inválidos" };
  // Un escenario nuevo no puede empezar en un mes que ya pasó; uno que ya estaba
  // guardado se conserva (el motor lo corre desde mañana).
  const current = nowMonthKey();
  // Activar, desactivar, renombrar o cambiar el color no cuenta como cambio.
  const key = (item: ProjectionScenario) =>
    JSON.stringify({ ...item, active: true, title: undefined, color: undefined });
  const previous = new Set(getProjectionSettings().settings.scenarios.map(key));
  const past = parsed.data.scenarios.some(
    (item) => !previous.has(key(item)) && scenarioMonths(item).some((month) => month < current),
  );
  if (past) return { ok: false, error: "Un escenario no puede empezar en un mes que ya pasó" };
  try {
    setSetting(PROJECTION_SETTINGS_KEY, JSON.stringify(parsed.data));
    revalidatePath("/proyeccion");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudieron guardar los ajustes de la proyección" };
  }
}
