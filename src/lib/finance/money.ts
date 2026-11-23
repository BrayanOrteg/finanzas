export const CURRENCY = "COP";
export const LOCALE = "es-CO";

export function toCents(value: number): number {
  return Math.round(value * 100);
}

/**
 * Convierte texto escrito por una persona (COP) a centavos.
 * Acepta "1.234.567", "1234567", "$ 1.234,50", "1234.56", "(25.000)".
 */
export function parseAmountToCents(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.round(raw * 100) : null;
  }

  let text = raw.trim();
  if (!text) return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.includes("-")) {
    negative = true;
    text = text.replace(/-/g, "");
  }

  text = text.replace(/[^\d.,]/g, "");
  if (!text) return null;

  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  let decimalIndex = -1;

  if (lastDot >= 0 && lastComma >= 0) {
    decimalIndex = Math.max(lastDot, lastComma);
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? "." : ",";
    const index = lastDot >= 0 ? lastDot : lastComma;
    const occurrences = text.split(sep).length - 1;
    const tail = text.slice(index + 1);
    const head = text.slice(0, index);

    if (occurrences > 1) {
      decimalIndex = -1;
    } else if (tail.length === 3 && head.length > 0 && head.length <= 3) {
      // "1.234" / "12.345" => separador de miles en Colombia
      decimalIndex = -1;
    } else if (tail.length > 0 && tail.length <= 2) {
      decimalIndex = index;
    } else {
      decimalIndex = -1;
    }
  }

  let normalized: string;
  if (decimalIndex >= 0) {
    const head = text.slice(0, decimalIndex).replace(/[.,]/g, "");
    const tail = text.slice(decimalIndex + 1).replace(/[.,]/g, "");
    normalized = `${head || "0"}.${tail}`;
  } else {
    normalized = text.replace(/[.,]/g, "");
  }

  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100) * (negative ? -1 : 1);
}

export function formatMoney(
  cents: number,
  options: { decimals?: boolean; compact?: boolean; signed?: boolean; currency?: boolean } = {},
): string {
  const { decimals = false, compact = false, signed = false, currency = true } = options;
  const value = cents / 100;
  const formatter = new Intl.NumberFormat(LOCALE, {
    style: currency ? "currency" : "decimal",
    currency: CURRENCY,
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
    notation: compact ? "compact" : "standard",
    signDisplay: signed ? "exceptZero" : "auto",
  });
  return formatter.format(value);
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPercent(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "—";
  return `${formatNumber(value, decimals)}%`;
}

export function safeRatio(part: number, total: number): number {
  if (!total) return 0;
  return (part / total) * 100;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function centsToInput(cents: number): string {
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(
    Math.round(cents / 100),
  );
}
