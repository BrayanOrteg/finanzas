/**
 * Prestaciones sociales colombianas (prima de servicios y cesantías).
 *
 * Ambas son "un mes de salario por año trabajado", proporcionales al tiempo
 * efectivamente trabajado. La ley liquidó con año comercial (360 días, semestre
 * de 180), así que ese es el denominador: con el año completo trabajado sale
 * exactamente un mes, sin pasarse.
 */
import { clampDayOfMonth } from "@/lib/finance/dates";

/** Días de un semestre y de un año en el calendario comercial. */
export const SEMESTER_DAYS = 180;
export const YEAR_DAYS = 360;

/** Semestres de la prima: 1 ene–30 jun (se paga en junio) y 1 jul–31 dic (en diciembre). */
const SEMESTERS = [
  { half: 1, from: "01-01", to: "06-30", payMonth: 6 },
  { half: 2, from: "07-01", to: "12-31", payMonth: 12 },
] as const;

/** Deadline legal de consignación de cesantías: 28 de febrero del año siguiente. */
export const CESANTIAS_DEADLINE_MONTH = 2;
export const CESANTIAS_DEADLINE_DAY = 28;

export type BenefitsInput = {
  /** Salario ordinario mensual, en centavos. Es la base de ambas prestaciones. */
  grossMonthly: number;
  /** Fecha de ingreso. Null = sin dato: no se puede prorratear. */
  startDate: string | null;
};

/** Días calendario inclusivos entre dos fechas (ambas incluidas), sin zona horaria. */
function inclusiveDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

/**
 * Días trabajados dentro de un periodo, acotados por la fecha de ingreso y por hoy.
 * Sin fecha de ingreso el resultado es CERO: no se puede inventar un año trabajado
 * (el monto anual de prima alimenta el cálculo de renta, y un invento ahí es plata
 * que la app te muestra como ingreso que no tienes).
 */
function workedDays(
  periodFrom: string,
  periodTo: string,
  input: BenefitsInput,
  cutoff?: string,
): number {
  if (!input.startDate) return 0;
  const from = input.startDate > periodFrom ? input.startDate : periodFrom;
  const to = cutoff && cutoff < periodTo ? cutoff : periodTo;
  if (from > to) return 0;
  return inclusiveDays(from, to);
}

/**
 * Prima de un semestre: base × días trabajados / 360. El denominador es el AÑO
 * (la prima es un mes por año), así que un semestre completo da medio mes y el
 * prorrateo nunca puede pasarse de ahí.
 */
export function primaSemesterAmount(
  year: number,
  half: 1 | 2,
  input: BenefitsInput,
  cutoff?: string,
): number {
  const semester = SEMESTERS[half - 1];
  const days = Math.min(
    SEMESTER_DAYS,
    workedDays(`${year}-${semester.from}`, `${year}-${semester.to}`, input, cutoff),
  );
  return Math.round((Math.max(0, input.grossMonthly) * days) / YEAR_DAYS);
}

/** Prima de un año calendario (los dos semestres). Lo ya recibido manda sobre el cálculo. */
export function primaYearAmount(
  year: number,
  input: BenefitsInput,
  cutoff?: string,
  received: PrimaReceipts = {},
): number {
  return ([1, 2] as const).reduce(
    (sum, half) => sum + (received[primaKey(year, half)] ?? primaSemesterAmount(year, half, input, cutoff)),
    0,
  );
}

/**
 * Prima ya recibida, por semestre: `primaKey(año, semestre)` → monto real del
 * movimiento, en centavos. Ese semestre deja de esperarse y suma lo que llegó.
 */
export type PrimaReceipts = Readonly<Record<string, number>>;

export function primaKey(year: number, half: 1 | 2): string {
  return `${year}-${half}`;
}

export type PrimaEvent = {
  date: string;
  amount: number;
  /** Año del semestre (no siempre el del pago: un semestre puede rodar al siguiente). */
  year: number;
  half: 1 | 2;
  label: string;
  /** Días trabajados que dan derecho a este pago. */
  days: number;
};

/**
 * Pagos de prima entre `from` y `to`. El día cae en el día de pago de la nómina
 * (`payDay`), no en el límite legal: cada empleador paga cuando puede, dentro del
 * plazo (los primeros 30 días de junio y los primeros 20 de diciembre).
 */
export function primaEventsInRange(
  input: BenefitsInput,
  from: string,
  to: string,
  payDay: number | null,
  /** Semestres ya recibidos: no se esperan otra vez. */
  received: PrimaReceipts = {},
): PrimaEvent[] {
  if (!input.startDate || input.grossMonthly <= 0) return [];
  const day = payDay ?? 20;
  const start = input.startDate;
  const out: PrimaEvent[] = [];

  // Un año extra a cada lado: un semestre puede rodar al pago siguiente (abajo),
  // y ese pago puede caer dentro de la ventana pedida.
  const firstYear = Number(from.slice(0, 4)) - 1;
  const lastYear = Number(to.slice(0, 4)) + 1;
  for (let year = firstYear; year <= lastYear; year += 1) {
    for (const semester of SEMESTERS) {
      if (primaKey(year, semester.half) in received) continue;
      const amount = primaSemesterAmount(year, semester.half, input);
      if (amount <= 0) continue;
      let date = clampDayOfMonth(
        `${year}-${String(semester.payMonth).padStart(2, "0")}-01`,
        day,
      );
      // No puede pagarte un semestre antes de que entraras: ese dinero se paga
      // junto con el siguiente. Junio roda a diciembre, diciembre al junio del
      // año que sigue.
      while (date < start) {
        const month = Number(date.slice(5, 7));
        const paymentYear = Number(date.slice(0, 4));
        date =
          month === 6
            ? clampDayOfMonth(`${paymentYear}-12-01`, day)
            : clampDayOfMonth(`${paymentYear + 1}-06-01`, day);
      }
      if (date < from || date > to) continue;
      out.push({
        date,
        amount,
        year,
        half: semester.half,
        days: Math.min(
          SEMESTER_DAYS,
          workedDays(`${year}-${semester.from}`, `${year}-${semester.to}`, input),
        ),
        label: semester.half === 1 ? "Prima (1er semestre)" : "Prima (2º semestre)",
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export type CesantiasYear = { year: number; amount: number; days: number };

export type CesantiasState = {
  /** Acumulado del año en curso, hasta hoy. Todavía no se consigna. */
  accruedThisYear: number;
  year: number;
  /** Lo que se consigna el 28-feb del año siguiente. */
  lastYearTotal: number;
  lastYear: number;
  /** Total desde que entraste, sin rendimientos del fondo. */
  totalAccrued: number;
  /** Desglose por año, del más antiguo al más nuevo. */
  years: CesantiasYear[];
  /** Próxima fecha límite de consignación. */
  nextConsignDate: string;
};

/**
 * Cesantías: 1 mes por año, acumulado día a día y consignado una vez al año hasta
 * el 28 de febrero. shortcut: usa el salario bruto de HOY para todo el historial;
 * si tu sueldo subió, el acumulado de años anteriores queda por debajo del real.
 * Se arregla guardando el salario por año (una tabla) cuando eso importe de verdad.
 */
export function cesantiasState(input: BenefitsInput, asOf: string): CesantiasState | null {
  if (!input.startDate || input.grossMonthly <= 0) return null;
  const thisYear = Number(asOf.slice(0, 4));
  const startYear = Number(input.startDate.slice(0, 4));
  if (startYear > thisYear) return null;

  const years: CesantiasYear[] = [];
  for (let year = startYear; year <= thisYear; year += 1) {
    // El año en curso se acumula hasta hoy; los anteriores ya cerraron.
    const cutoff = year === thisYear ? asOf : `${year}-12-31`;
    const days = Math.min(
      YEAR_DAYS,
      workedDays(`${year}-01-01`, `${year}-12-31`, input, cutoff),
    );
    years.push({
      year,
      days,
      amount: Math.round((input.grossMonthly * days) / YEAR_DAYS),
    });
  }

  const current = years[years.length - 1];
  const previous = years.length > 1 ? years[years.length - 2] : null;

  return {
    accruedThisYear: current.amount,
    year: current.year,
    lastYearTotal: previous?.amount ?? 0,
    lastYear: previous?.year ?? thisYear - 1,
    totalAccrued: years.reduce((sum, item) => sum + item.amount, 0),
    years,
    nextConsignDate: clampDayOfMonth(`${thisYear + 1}-02-01`, CESANTIAS_DEADLINE_DAY),
  };
}
