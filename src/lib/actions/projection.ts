"use server";

import { revalidatePath } from "next/cache";
import { setSetting } from "@/lib/queries";
import {
  PROJECTION_SETTINGS_KEY,
  projectionSettingsSchema,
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
