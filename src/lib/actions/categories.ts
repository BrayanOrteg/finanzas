"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, lastId, tx } from "@/lib/db";
import type { ActionResult } from "@/lib/types";

const categorySchema = z.object({
  id: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Escribe un nombre").max(60),
  kind: z.enum(["income", "expense"]),
  color: z.string().max(20).default("#94a3b8"),
  icon: z.string().max(40).default("CircleEllipsis"),
  isFamily: z.boolean().default(false),
});

export type CategoryInput = z.input<typeof categorySchema>;

export async function saveCategory(input: CategoryInput): Promise<ActionResult<number>> {
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const data = parsed.data;

  try {
    if (data.id) {
      db.prepare(
        "UPDATE categories SET name = ?, kind = ?, color = ?, icon = ?, is_family = ? WHERE id = ?",
      ).run(data.name, data.kind, data.color, data.icon, data.isFamily ? 1 : 0, data.id);
      revalidatePath("/", "layout");
      return { ok: true, data: data.id };
    }
    const result = db.prepare(
      "INSERT INTO categories (name, kind, color, icon, is_family) VALUES (?, ?, ?, ?, ?)",
    ).run(data.name, data.kind, data.color, data.icon, data.isFamily ? 1 : 0);
    revalidatePath("/", "layout");
    return { ok: true, data: lastId(result) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo guardar la categoría (¿ya existe?)" };
  }
}

export async function setCategoryArchived(id: number, archived: boolean): Promise<ActionResult> {
  try {
    db.prepare("UPDATE categories SET archived = ? WHERE id = ?").run(archived ? 1 : 0, id);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "No se pudo actualizar la categoría" };
  }
}

export async function deleteCategory(id: number): Promise<ActionResult> {
  try {
    // El borrado arrastra en cascada subcategorías y TODOS los presupuestos de
    // esta categoría, y deja los movimientos sin clasificar. La UI promete que
    // solo se puede si está vacía: aquí se cumple esa promesa, dentro de la
    // misma transacción para que nadie inserte un movimiento entre la cuenta y
    // el borrado.
    tx(() => {
      const used = db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM transactions WHERE category_id = ?) AS movements,
             (SELECT COUNT(*) FROM budgets WHERE category_id = ?) AS budgets,
             (SELECT COUNT(*) FROM categories WHERE parent_id = ?) AS children`,
        )
        .get(id, id, id) as { movements: number; budgets: number; children: number };
      if (used.movements || used.budgets || used.children) {
        const parts = [
          used.movements ? `${used.movements} movimientos` : "",
          used.budgets ? `${used.budgets} presupuestos` : "",
          used.children ? `${used.children} subcategorías` : "",
        ].filter(Boolean);
        throw new Error(`Tiene ${parts.join(", ")}.`);
      }
      db.prepare("DELETE FROM categories WHERE id = ?").run(id);
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Tiene ")) {
      return {
        ok: false,
        error: `${message} Márcala como inactiva para dejar de verla sin perder el histórico.`,
      };
    }
    console.error(error);
    return { ok: false, error: "No se pudo eliminar la categoría" };
  }
}
