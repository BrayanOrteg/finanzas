"use server";

import { revalidatePath } from "next/cache";
import { clearAllData, loadDemoData } from "@/lib/demo";
import type { ActionResult } from "@/lib/types";

export async function loadDemo(): Promise<ActionResult> {
  try {
    loadDemoData();
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudieron cargar los datos de ejemplo" };
  }
}

export async function clearData(): Promise<ActionResult> {
  try {
    clearAllData();
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudieron borrar los datos" };
  }
}
