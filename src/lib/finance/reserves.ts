/**
 * Recurrentes que se apartan en vez de descontarse.
 *
 * La plata sigue en la cuenta: la app la resta de lo disponible, pero solo
 * registra el gasto cuando dices que la usaste. `next_run` es la fecha del
 * apartado vigente; si ya pasó, está abierto. Mientras siga abierto no se
 * aparta otro, aunque pasen varios meses: por eso nunca se acumulan.
 */
import { addFrequency, clampDayOfMonth, isoAddDays } from "@/lib/finance/dates";

export type ReserveRule = {
  next_run: string;
  end_date: string | null;
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  interval_count: number;
  day_of_month: number | null;
};

/** ¿Hay plata apartada hoy? */
export function reserveIsOpen(rule: Pick<ReserveRule, "next_run">, today: string): boolean {
  return rule.next_run <= today;
}

/**
 * Próximo apartado después de usar (o liberar) el vigente el día `closedOn`.
 * Avanza al menos un periodo y salta los que pasaron mientras estaba abierto.
 */
export function nextReserveDate(rule: ReserveRule, closedOn: string): string {
  let next = rule.next_run;
  for (let guard = 0; guard < 3000; guard += 1) {
    next = addFrequency(next, rule.frequency, Math.max(1, rule.interval_count || 1));
    if (rule.frequency === "monthly" && rule.day_of_month) {
      next = clampDayOfMonth(next, rule.day_of_month);
    }
    if (next > closedOn) break;
  }
  return next;
}

/**
 * Fecha en la que el apartado pesa dentro de un rango, o null. Es una sola: no
 * se proyecta el siguiente porque depende de que uses este. Uno abierto pesa
 * desde hoy (o desde mañana en los rangos que empiezan mañana).
 */
export function reserveDateInRange(
  rule: Pick<ReserveRule, "next_run" | "end_date">,
  from: string,
  to: string,
  today: string,
): string | null {
  if (!reserveIsOpen(rule, today)) {
    if (rule.end_date && rule.next_run > rule.end_date) return null;
    return rule.next_run >= from && rule.next_run <= to ? rule.next_run : null;
  }
  if (from > isoAddDays(today, 1) || to < today) return null;
  return from > today ? from : today;
}
