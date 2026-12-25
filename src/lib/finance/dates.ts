import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  endOfMonth,
  format,
  parseISO,
  startOfMonth,
} from "date-fns";
import { es } from "date-fns/locale";

export function todayISO(): string {
  return format(new Date(), "yyyy-MM-dd");
}

export function nowMonthKey(): string {
  return format(new Date(), "yyyy-MM");
}

export function monthKeyFromDate(date: Date | string): string {
  const value = typeof date === "string" ? parseISO(date) : date;
  return format(value, "yyyy-MM");
}

export function monthLabel(month: string, short = false): string {
  const date = parseISO(`${month}-01`);
  const label = format(date, short ? "MMM yyyy" : "MMMM yyyy", { locale: es });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function monthShortLabel(month: string): string {
  const date = parseISO(`${month}-01`);
  return format(date, "MMM", { locale: es }).replace(".", "");
}

export function monthRange(month: string): { start: string; end: string } {
  const date = parseISO(`${month}-01`);
  return {
    start: format(startOfMonth(date), "yyyy-MM-dd"),
    end: format(endOfMonth(date), "yyyy-MM-dd"),
  };
}

export function addMonthsToKey(month: string, amount: number): string {
  return format(addMonths(parseISO(`${month}-01`), amount), "yyyy-MM");
}

export function monthsBetween(start: string, end: string): number {
  const a = parseISO(`${start}-01`);
  const b = parseISO(`${end}-01`);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}

export function lastMonths(count: number, from = nowMonthKey()): string[] {
  return Array.from({ length: count }, (_, index) =>
    addMonthsToKey(from, index - (count - 1)),
  );
}

export function nextMonths(count: number, from = nowMonthKey()): string[] {
  return Array.from({ length: count }, (_, index) => addMonthsToKey(from, index));
}

export function formatDate(iso: string, pattern = "d MMM yyyy"): string {
  if (!iso) return "—";
  const date = parseISO(iso.length === 10 ? iso : iso.slice(0, 10));
  if (Number.isNaN(date.getTime())) return iso;
  return format(date, pattern, { locale: es });
}

export function formatDateShort(iso: string): string {
  return formatDate(iso, "d MMM");
}

export function daysUntil(iso: string, from = new Date()): number {
  return differenceInCalendarDays(parseISO(iso), from);
}

export function addMonthsISO(iso: string, amount: number): string {
  return format(addMonths(parseISO(iso), amount), "yyyy-MM-dd");
}

export function addFrequency(
  iso: string,
  frequency: "weekly" | "biweekly" | "monthly" | "yearly",
  interval = 1,
): string {
  const date = parseISO(iso);
  switch (frequency) {
    case "weekly":
      return format(addWeeks(date, interval), "yyyy-MM-dd");
    case "biweekly":
      return format(addWeeks(date, interval * 2), "yyyy-MM-dd");
    case "yearly":
      return format(addYears(date, interval), "yyyy-MM-dd");
    case "monthly":
    default:
      return format(addMonths(date, interval), "yyyy-MM-dd");
  }
}

export function clampDayOfMonth(iso: string, day: number | null): string {
  if (!day) return iso;
  const date = parseISO(iso);
  const lastDay = endOfMonth(date).getDate();
  const safeDay = Math.min(Math.max(day, 1), lastDay);
  return format(new Date(date.getFullYear(), date.getMonth(), safeDay), "yyyy-MM-dd");
}

export type Recurrence = {
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  interval_count: number;
  day_of_month: number | null;
};

/** Siguiente ocurrencia de una regla. El día fijo se recorta en meses cortos. */
export function advanceRecurring(iso: string, rule: Recurrence): string {
  const next = addFrequency(iso, rule.frequency, Math.max(1, rule.interval_count || 1));
  return rule.frequency === "monthly" ? clampDayOfMonth(next, rule.day_of_month) : next;
}

/** Primera ocurrencia desde `today` (hoy cuenta), sin perder la fase de la regla. */
export function firstOccurrenceFrom(anchor: string, today: string, rule: Recurrence): string {
  let next = anchor;
  for (let guard = 0; next < today && guard < 3000; guard += 1) {
    next = advanceRecurring(next, rule);
  }
  return next;
}

/**
 * Primera ocurrencia de una regla que empieza en `startDate`. En una mensual con
 * día fijo es ese día del mes de inicio, o del siguiente si ya había pasado.
 */
export function firstAnchor(startDate: string, rule: Recurrence): string {
  if (rule.frequency !== "monthly" || !rule.day_of_month) return startDate;
  const candidate = clampDayOfMonth(`${startDate.slice(0, 7)}-01`, rule.day_of_month);
  return candidate >= startDate
    ? candidate
    : clampDayOfMonth(`${addMonthsToKey(startDate.slice(0, 7), 1)}-01`, rule.day_of_month);
}

/** Ocurrencias desde `anchor` anteriores a `today` (hoy no cuenta). */
export function countOccurrences(anchor: string, today: string, rule: Recurrence): number {
  let count = 0;
  for (let next = anchor; next < today && count < 3000; next = advanceRecurring(next, rule)) {
    count += 1;
  }
  return count;
}

export function isoAddDays(iso: string, days: number): string {
  return format(addDays(parseISO(iso), days), "yyyy-MM-dd");
}

export function isSameMonth(iso: string, month: string): boolean {
  return iso.slice(0, 7) === month;
}

export function humanMonthDiff(months: number): string {
  if (months <= 0) return "0 meses";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest} ${rest === 1 ? "mes" : "meses"}`;
  if (rest === 0) return `${years} ${years === 1 ? "año" : "años"}`;
  return `${years} ${years === 1 ? "año" : "años"} y ${rest} ${rest === 1 ? "mes" : "meses"}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Arma la fecha y comprueba que exista de verdad: un extracto con 2026-02-30 o
 * mes 13 no debe entrar como movimiento válido.
 */
function isoOrNull(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Desde este año de dos dígitos se lee 19xx: "99" es 1999 y "26" es 2026. */
const CENTURY_PIVOT = 70;

/** Fecha de un extracto: `aaaa-mm-dd`, `dd/mm/aaaa` o `dd/mm/aa`. */
export function parseFlexibleDate(value: string): string | null {
  const text = (value ?? "").trim();
  if (!text) return null;

  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (match) return isoOrNull(Number(match[1]), Number(match[2]), Number(match[3]));

  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(text);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += year >= CENTURY_PIVOT ? 1900 : 2000;
    const iso = isoOrNull(year, Number(match[2]), Number(match[1]));
    if (iso) return iso;
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
  }
  return null;
}
