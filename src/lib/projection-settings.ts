/**
 * Lo que el usuario guarda de la proyección (clave `projection_settings` de
 * `settings`, en JSON): los ajustes del gasto variable y los escenarios. El
 * mismo esquema valida al guardar y al leer, así un JSON viejo o dañado vuelve a
 * los valores por defecto en vez de romper la página.
 */
import { z } from "zod";

export const PROJECTION_SETTINGS_KEY = "projection_settings";

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const cents = z.number().int().nonnegative().max(1_000_000_000_000);
const positiveCents = cents.refine((value) => value > 0);
const id = z.number().int().positive();

export const variableAdjustmentsSchema = z.object({
  /** % sobre el promedio de las categorías sin ajuste propio. */
  globalPct: z.number().min(-100).max(1000).default(0),
  /** Monto mensual que reemplaza el promedio de esa categoría (0 = sin categoría). */
  byCategory: z
    .array(z.object({ categoryId: z.number().int().nonnegative(), monthly: cents }))
    .max(500)
    .default([])
    .refine(
      (items) => new Set(items.map((item) => item.categoryId)).size === items.length,
      "Una categoría tiene dos ajustes",
    ),
});

const base = { id: z.string().min(1).max(64), active: z.boolean().default(true) };

export const scenarioSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("salary"), from: month, monthly: positiveCents }),
  z.object({
    ...base,
    type: z.literal("oneoff"),
    month,
    amount: positiveCents,
    name: z.string().trim().min(1).max(80),
    direction: z.enum(["in", "out"]),
  }),
  z.object({
    ...base,
    type: z.literal("loan"),
    amount: positiveCents,
    rateEa: z.number().min(0).max(200),
    termMonths: z.number().int().min(1).max(360),
    month,
    paymentDay: z.number().int().min(1).max(31),
  }),
  z.object({
    ...base,
    type: z.literal("card_purchase"),
    amount: positiveCents,
    cardId: id,
    installments: z.number().int().min(1).max(60),
    month,
    rateEa: z.number().min(0).max(200).nullable(),
  }),
  z.object({ ...base, type: z.literal("extra_payment"), debtId: id, monthly: positiveCents }),
  z.object({
    ...base,
    type: z.literal("lend"),
    amount: positiveCents,
    month,
    repayMonth: month,
    installments: z.number().int().min(1).max(60),
  }),
  z.object({
    ...base,
    type: z.literal("receivable"),
    familyEntryId: id.nullable(),
    amount: positiveCents.nullable(),
    month: month.nullable(),
    allDated: z.boolean(),
  }),
]);

export const projectionSettingsSchema = z.object({
  variable: variableAdjustmentsSchema.default({ globalPct: 0, byCategory: [] }),
  scenarios: z.array(scenarioSchema).max(50).default([]),
});

export type ProjectionScenario = z.infer<typeof scenarioSchema>;
export type ProjectionSettings = z.infer<typeof projectionSettingsSchema>;
export type ProjectionSettingsInput = z.input<typeof projectionSettingsSchema>;

export const DEFAULT_PROJECTION_SETTINGS: ProjectionSettings = {
  variable: { globalPct: 0, byCategory: [] },
  scenarios: [],
};

/**
 * Lee el JSON guardado. Vacío = valores por defecto sin aviso; inválido =
 * valores por defecto con aviso para la pantalla.
 */
export function parseProjectionSettings(raw: string | null | undefined): {
  settings: ProjectionSettings;
  warning: string | null;
} {
  if (!raw) return { settings: DEFAULT_PROJECTION_SETTINGS, warning: null };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    json = undefined;
  }
  const parsed = projectionSettingsSchema.safeParse(json);
  if (!parsed.success) {
    return {
      settings: DEFAULT_PROJECTION_SETTINGS,
      warning: "Los ajustes guardados de la proyección no se pudieron leer: se usan los valores por defecto.",
    };
  }
  return { settings: parsed.data, warning: null };
}
