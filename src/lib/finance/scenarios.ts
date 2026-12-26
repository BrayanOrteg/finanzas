/**
 * Escenarios de la proyección ("¿y si…?"). Cada escenario se traduce en
 * movimientos con fecha (grupo `scenario`) que se suman a la base, y a veces en
 * líneas de deuda nuevas o en una que reemplaza a otra (abono extra). Varios
 * escenarios se combinan sumando sus movimientos: el orden no importa.
 *
 * Funciones puras: el cliente las corre al activar o editar un escenario.
 */
import { buildSchedule, type AmortizationInput, type AmortizationRow } from "./amortization";
import { nextStatementDate, paymentDateForStatement, purchaseRateEa } from "./card";
import { addMonthsToKey, clampDayOfMonth } from "./dates";
import type { DebtLine, ProjectionEvent } from "./projection";
import type { ProjectionScenario } from "@/lib/projection-settings";

export type ScenarioDebt = {
  id: number;
  name: string;
  /** Tu fracción del cronograma (0–1). */
  fraction: number;
  /** Saldo total de hoy (tuyo y de otros). */
  currentBalance: number;
  /** Tu parte del saldo de hoy. */
  myBalance: number;
  /** Cuota configurada o calculada del cronograma actual. */
  monthlyPayment: number;
  scheduleInput: AmortizationInput;
  rows: AmortizationRow[];
  /** Fracción ya pagada de cada cuota, por fecha. */
  paidFractions: Array<[string, number]>;
};

export type ScenarioCard = { id: number; name: string; statementDay: number; paymentDay: number };

export type ScenarioReceivable = {
  id: number;
  memberName: string;
  description: string;
  amount: number;
  dueDate: string | null;
};

export type ScenarioContext = {
  today: string;
  /** Primer día del recorrido (mañana). */
  from: string;
  to: string;
  /** Eventos de la base: el cambio de sueldo escala los `salary`. */
  baseEvents: ProjectionEvent[];
  /** "Ingreso mensual" de Ajustes (neto con auxilios). */
  monthlyIncome: number;
  debts: ScenarioDebt[];
  cards: ScenarioCard[];
  receivables: ScenarioReceivable[];
};

export type ScenarioOutcome = {
  events: ProjectionEvent[];
  /** Líneas de deuda nuevas o que reemplazan a otra con el mismo id. */
  debtLines: DebtLine[];
  /** Ids de líneas de la base que este escenario reemplaza. */
  replaces: string[];
  /** Por qué el escenario no produce nada (dato que falta o ya no existe). */
  warning: string | null;
  /** Primera cuota completa de un crédito nuevo (para la capacidad). */
  newInstallment: number | null;
  /** Abono extra: cuándo termina ahora y cuánto ahorras. */
  payoff: {
    debtId: number;
    payoffDate: string | null;
    monthsSooner: number;
    interestSaved: number;
  } | null;
};

/** "El mes X": el día 1 de ese mes, o mañana si es el mes en curso (o ya pasó). */
export function scenarioMonthDate(month: string, from: string): string {
  const first = `${month}-01`;
  return first < from ? from : first;
}

function empty(warning: string | null = null): ScenarioOutcome {
  return { events: [], debtLines: [], replaces: [], warning, newInstallment: null, payoff: null };
}

function scheduleLine(id: string, name: string, rows: AmortizationRow[], since: string): DebtLine {
  return {
    id,
    name,
    balanceToday: 0,
    fraction: 1,
    rows: rows.map((row) => ({ date: row.date, balance: row.balance, principal: row.principal + row.extra })),
    since,
  };
}

export function scenarioEvents(scenario: ProjectionScenario, ctx: ScenarioContext): ScenarioOutcome {
  const out = empty();
  const push = (suffix: string, date: string, amount: number, label: string, meta?: string) => {
    if (!amount || date < ctx.from || date > ctx.to) return;
    out.events.push({
      id: `scenario-${scenario.id}-${suffix}`,
      date,
      kind: amount > 0 ? "income" : "expense",
      label,
      amount,
      informational: false,
      meta,
      group: "scenario",
    });
  };

  switch (scenario.type) {
    case "salary": {
      if (ctx.monthlyIncome <= 0) {
        return empty("Falta tu ingreso mensual en Ajustes: sin él no se puede escalar el sueldo.");
      }
      const start = scenarioMonthDate(scenario.from, ctx.from);
      const ratio = scenario.monthly / ctx.monthlyIncome - 1;
      for (const event of ctx.baseEvents) {
        if (event.kind !== "salary" || event.date < start) continue;
        push(event.id, event.date, Math.round(event.amount * ratio), "Cambio de sueldo", event.label);
      }
      return out;
    }

    case "oneoff": {
      const sign = scenario.direction === "in" ? 1 : -1;
      push("once", scenarioMonthDate(scenario.month, ctx.from), sign * scenario.amount, scenario.name);
      return out;
    }

    case "loan": {
      const start = scenarioMonthDate(scenario.month, ctx.from);
      const firstPaymentDate = clampDayOfMonth(
        `${addMonthsToKey(start.slice(0, 7), 1)}-01`,
        scenario.paymentDay,
      );
      const schedule = buildSchedule({
        principal: scenario.amount,
        annualRateEa: scenario.rateEa,
        termMonths: scenario.termMonths,
        startDate: start,
        paymentDay: scenario.paymentDay,
        firstPaymentDate,
      });
      push("disbursement", start, scenario.amount, "Préstamo nuevo", "Desembolso");
      for (const row of schedule.rows) {
        push(`row-${row.n}`, row.date, -row.payment, "Cuota préstamo nuevo", `${row.n}/${schedule.months}`);
      }
      out.debtLines.push(scheduleLine(`scenario-${scenario.id}`, "Préstamo nuevo", schedule.rows, start));
      out.newInstallment = schedule.rows[0]?.payment ?? null;
      return out;
    }

    case "card_purchase": {
      const card = ctx.cards.find((item) => item.id === scenario.cardId);
      if (!card) return empty("La tarjeta de este escenario ya no existe.");
      const date = scenarioMonthDate(scenario.month, ctx.from);
      // El mismo ciclo que buildCardSchedule (compra → corte → pago), con saldo.
      const firstPayment = paymentDateForStatement(
        nextStatementDate(date, card.statementDay),
        card.paymentDay,
      );
      const schedule = buildSchedule({
        principal: scenario.amount,
        annualRateEa: scenario.rateEa ?? purchaseRateEa(scenario.installments),
        termMonths: scenario.installments,
        startDate: date,
        paymentDay: card.paymentDay,
        firstPaymentDate: firstPayment,
      });
      for (const row of schedule.rows) {
        push(`row-${row.n}`, row.date, -row.payment, `Cuota compra con ${card.name}`, `${row.n}/${schedule.months}`);
      }
      out.debtLines.push(scheduleLine(`scenario-${scenario.id}`, `Compra con ${card.name}`, schedule.rows, date));
      out.newInstallment = schedule.rows[0]?.payment ?? null;
      return out;
    }

    case "extra_payment": {
      const debt = ctx.debts.find((item) => item.id === scenario.debtId);
      if (!debt || debt.currentBalance <= 0) return empty("La deuda de este escenario ya no tiene saldo.");
      const paid = new Map(debt.paidFractions);
      const paidOf = (date: string) => paid.get(date) ?? 0;
      const firstPending = debt.rows.find((row) => row.date >= ctx.from && paidOf(row.date) < 1);
      if (!firstPending) return empty("A esta deuda no le quedan cuotas por pagar.");

      const schedule = buildSchedule({
        ...debt.scheduleInput,
        principal: debt.currentBalance,
        monthlyPayment: debt.monthlyPayment,
        extraPayment: (debt.scheduleInput.extraPayment ?? 0) + scenario.monthly,
        startDate: ctx.today,
        firstPaymentDate: firstPending.date,
      });

      // Lo que te toca en cada fecha, descontando lo ya pagado de esa cuota
      // (igual que debtPaymentsInRange).
      const oldRows = debt.rows.filter((row) => row.date >= firstPending.date);
      const oldByDate = new Map(oldRows.map((row) => [row.date, row]));
      const already = (date: string) => {
        const row = oldByDate.get(date);
        return row ? Math.round(row.payment * paidOf(date)) : 0;
      };
      const mine = (payment: number, date: string) =>
        Math.max(0, Math.round(payment * debt.fraction) - already(date));
      const delta = new Map<string, number>();
      for (const row of oldRows) delta.set(row.date, (delta.get(row.date) ?? 0) + mine(row.payment, row.date));
      for (const row of schedule.rows) delta.set(row.date, (delta.get(row.date) ?? 0) - mine(row.payment, row.date));
      for (const [date, saved] of [...delta.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        push(
          date,
          date,
          saved,
          saved < 0 ? `Abono extra a ${debt.name}` : `Cuota que ya no pagas: ${debt.name}`,
        );
      }

      const lineId = `debt-${debt.id}`;
      if (debt.fraction > 0 && debt.myBalance > 0) {
        out.replaces.push(lineId);
        out.debtLines.push({
          id: lineId,
          name: debt.name,
          balanceToday: debt.myBalance,
          fraction: debt.fraction,
          rows: schedule.rows.map((row) => ({
            date: row.date,
            balance: row.balance,
            principal: row.principal + row.extra,
          })),
        });
      }
      const oldInterest = oldRows.reduce((sum, row) => sum + row.interest, 0);
      out.payoff = {
        debtId: debt.id,
        payoffDate: schedule.payoffDate,
        monthsSooner: oldRows.length - schedule.rows.length,
        interestSaved: Math.max(0, Math.round((oldInterest - schedule.totalInterest) * debt.fraction)),
      };
      return out;
    }

    case "lend": {
      push("out", scenarioMonthDate(scenario.month, ctx.from), -scenario.amount, "Presto plata");
      const n = scenario.installments;
      const each = Math.floor(scenario.amount / n);
      for (let k = 0; k < n; k += 1) {
        const amount = k === n - 1 ? scenario.amount - each * (n - 1) : each;
        const date = scenarioMonthDate(addMonthsToKey(scenario.repayMonth, k), ctx.from);
        push(`back-${k + 1}`, date, amount, "Me devuelven lo que presté", n > 1 ? `${k + 1}/${n}` : undefined);
      }
      return out;
    }

    case "receivable": {
      if (scenario.allDated) {
        for (const item of ctx.receivables) {
          if (!item.dueDate) continue;
          const date = item.dueDate < ctx.from ? ctx.from : item.dueDate;
          push(`entry-${item.id}`, date, item.amount, `Me paga ${item.memberName}`, item.description || undefined);
        }
        return out;
      }
      if (!scenario.month) return empty("Falta el mes en que llega la plata.");
      const date = scenarioMonthDate(scenario.month, ctx.from);
      if (scenario.familyEntryId != null) {
        const item = ctx.receivables.find((entry) => entry.id === scenario.familyEntryId);
        if (!item) return empty("Esa entrada de Familia ya está saldada.");
        push(`entry-${item.id}`, date, item.amount, `Me paga ${item.memberName}`, item.description || undefined);
        return out;
      }
      push("amount", date, scenario.amount ?? 0, "Plata que me deben");
      return out;
    }
  }
}

/**
 * Junta los escenarios activos: sus movimientos y las líneas de deuda que
 * resultan (las de la base sin las reemplazadas, más las nuevas).
 */
export function applyScenarios(
  scenarios: ProjectionScenario[],
  ctx: ScenarioContext,
  baseLines: DebtLine[],
): {
  events: ProjectionEvent[];
  debtLines: DebtLine[];
  outcomes: Map<string, ScenarioOutcome>;
} {
  const outcomes = new Map<string, ScenarioOutcome>();
  const events: ProjectionEvent[] = [];
  const replaced = new Set<string>();
  const added: DebtLine[] = [];
  for (const scenario of scenarios) {
    const outcome = scenarioEvents(scenario, ctx);
    outcomes.set(scenario.id, outcome);
    if (!scenario.active) continue;
    events.push(...outcome.events);
    outcome.replaces.forEach((id) => replaced.add(id));
    added.push(...outcome.debtLines);
  }
  return {
    events,
    debtLines: [...baseLines.filter((line) => !replaced.has(line.id)), ...added],
    outcomes,
  };
}
