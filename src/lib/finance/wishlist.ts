import { buildCardSchedule, purchaseRateEa, type CardScheduleRow } from "@/lib/finance/card";
import type { CashflowEvent } from "@/lib/finance/calendar";
import { formatDate } from "@/lib/finance/dates";
import { formatMoney } from "@/lib/finance/money";

export type WishlistContext = {
  today: string;
  liquid: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  debtPayments: number;
  totalDebt: number;
  maxDebtRate: number;
  emergencyMonths: number;
  /** Obligaciones que faltan antes del próximo pago de nómina. */
  pendingUntilSalary: number;
  nextSalaryDate: string | null;
  /** Ingreso neto menos gastos promedio y cuotas de deuda. */
  freeThisMonth: number;
  /** Flujo futuro (salario, recurrentes, deudas) para proyectar saldos. */
  cashflow: CashflowEvent[];
};

export type WishlistCardInfo = {
  statementDay: number | null;
  paymentDay: number | null;
  creditLimit: number | null;
  balance: number;
};

export type WishlistEvaluationInput = {
  amount: number;
  targetDate: string | null;
  method: "cash" | "credit_card";
  installments: number;
  card?: WishlistCardInfo | null;
};

export type WishlistReason = {
  tone: "positive" | "warning" | "negative" | "info";
  text: string;
};

/** Saldo proyectado a una fecha, con el detalle que lo compone. */
export type WishlistProjectionEvent = {
  date: string;
  label: string;
  amount: number;
};

export type WishlistProjection = {
  date: string;
  balance: number;
  income: number;
  obligations: number;
  outflow: number;
  /** Detalle de los ingresos que entran hasta la fecha. */
  incomeEvents: WishlistProjectionEvent[];
  /** Detalle de las obligaciones que salen hasta la fecha. */
  obligationEvents: WishlistProjectionEvent[];
  /** Detalle de lo que corresponde a esta compra o al plan. */
  outflowEvents: WishlistProjectionEvent[];
};

export type WishlistEvaluation = {
  amount: number;
  method: "cash" | "credit_card";
  verdict: "recommended" | "tight" | "risky";
  verdictLabel: string;
  score: number;
  purchaseDate: string;
  schedule: CardScheduleRow[];
  firstPaymentDate: string | null;
  lastPaymentDate: string | null;
  monthlyPayment: number;
  /** Dinero que conviene apartar hoy (solo tarjeta). */
  reserved: number;
  availableNow: number;
  availableAfterReserve: number;
  freeThisMonth: number;
  afterPurchase: number;
  emergencyAfterMonths: number;
  impactPct: number;
  canPayNow: boolean;
  canCoverByTarget: boolean;
  monthsToSave: number | null;
  suggestedDate: string | null;
  creditAvailable: number | null;
  reasons: WishlistReason[];
  /** Frase que resume por qué es o no viable. */
  summary: string;
  /** Saldo proyectado al primer pago (o a la fecha de compra en efectivo). */
  projection: WishlistProjection | null;
  /** Saldo proyectado al último pago (si hay más de una cuota). */
  finalProjection: WishlistProjection | null;
};

function monthsLabel(months: number): string {
  return months === 1 ? "1 mes" : `${months} meses`;
}

/**
 * Único motor de riesgo: recorre el flujo de caja con fechas reales (sueldo,
 * recurrentes, cuotas) y las salidas de la compra o del plan, y devuelve el
 * saldo proyectado en cada fecha hito más el punto más bajo del recorrido.
 *
 * Antes convivían dos fórmulas que se contradecían en la misma tarjeta: esta y
 * un promedio mensual (`disponible + libreEsteMes × meses − acumulado`) que no
 * veía cuándo cae el sueldo.
 */
function projectSeries(
  context: WishlistContext,
  outflows: WishlistProjectionEvent[],
): { at: Map<string, WishlistProjection>; min: { balance: number; date: string | null } } {
  const future = (context.cashflow ?? [])
    .filter((event) => event.date > context.today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const own = [...outflows].sort((a, b) => a.date.localeCompare(b.date));
  const lastOutflow = own[own.length - 1]?.date ?? null;

  // Hitos: cada salida de la compra/plan y cada obligación existente dentro del
  // horizonte. El mínimo de un saldo acumulado siempre ocurre tras una salida.
  const milestones = new Set<string>(own.map((event) => event.date));
  for (const event of future) {
    if (event.amount < 0 && (!lastOutflow || event.date <= lastOutflow)) {
      milestones.add(event.date);
    }
  }

  const incomeEvents: WishlistProjectionEvent[] = [];
  const obligationEvents: WishlistProjectionEvent[] = [];
  let income = 0;
  let obligations = 0;
  let outflow = 0;
  let cursor = 0;
  let ownCursor = 0;
  let min = { balance: context.liquid, date: null as string | null };
  const at = new Map<string, WishlistProjection>();

  for (const date of [...milestones].sort((a, b) => a.localeCompare(b))) {
    while (cursor < future.length && future[cursor].date <= date) {
      const event = future[cursor++];
      if (event.amount > 0) {
        income += event.amount;
        incomeEvents.push({ date: event.date, label: event.label, amount: event.amount });
      } else {
        obligations += Math.abs(event.amount);
        obligationEvents.push({
          date: event.date,
          label: event.label,
          amount: Math.abs(event.amount),
        });
      }
    }
    while (ownCursor < own.length && own[ownCursor].date <= date) {
      outflow += own[ownCursor++].amount;
    }
    const balance = context.liquid + income - obligations - outflow;
    at.set(date, {
      date,
      balance,
      income,
      obligations,
      outflow,
      incomeEvents: [...incomeEvents],
      obligationEvents: [...obligationEvents],
      outflowEvents: own.filter((event) => event.date <= date),
    });
    if (balance < min.balance) min = { balance, date };
  }

  return { at, min };
}

export function evaluateWishlistItem(
  context: WishlistContext,
  input: WishlistEvaluationInput,
): WishlistEvaluation {
  const amount = Math.max(0, Math.round(input.amount));
  const purchaseDate = input.targetDate || context.today;
  const availableNow = Math.max(0, context.liquid - context.pendingUntilSalary);
  const freeThisMonth = context.freeThisMonth;
  const reasons: WishlistReason[] = [];
  let score = 100;
  let verdict: "recommended" | "tight" | "risky" = "recommended";

  let schedule: CardScheduleRow[] = [];
  let reserved = 0;
  let firstPaymentDate: string | null = null;
  let lastPaymentDate: string | null = null;
  let monthlyPayment = 0;
  let creditAvailable: number | null = null;
  let afterPurchase = context.liquid;
  let emergencyAfterMonths =
    context.monthlyExpenses > 0 ? context.liquid / context.monthlyExpenses : 99;
  let canPayNow = false;
  let canCoverByTarget = false;
  let monthsToSave: number | null = null;
  let suggestedDate: string | null = null;
  let projection: WishlistProjection | null = null;
  let finalProjection: WishlistProjection | null = null;
  // Punto más bajo del saldo proyectado dentro del horizonte de esta compra.
  let minProjection: { balance: number; date: string | null } = {
    balance: context.liquid,
    date: null,
  };

  if (amount <= 0) {
    return {
      amount,
      method: input.method,
      verdict: "recommended",
      verdictLabel: "Sin monto",
      score: 100,
      purchaseDate,
      schedule: [],
      firstPaymentDate: null,
      lastPaymentDate: null,
      monthlyPayment: 0,
      reserved: 0,
      availableNow,
      availableAfterReserve: availableNow,
      freeThisMonth,
      afterPurchase: context.liquid,
      emergencyAfterMonths,
      impactPct: 0,
      canPayNow: true,
      canCoverByTarget: true,
      monthsToSave: null,
      suggestedDate: null,
      creditAvailable: null,
      reasons: [{ tone: "info", text: "Escribe un monto para evaluar la compra." }],
      summary: "Escribe un monto para evaluar la compra.",
      projection: null,
      finalProjection: null,
    };
  }

  if (input.method === "credit_card") {
    const card = input.card;
    const missingCycle = !card?.statementDay || !card?.paymentDay;
    const statementDay = card?.statementDay ?? 15;
    const paymentDay = card?.paymentDay ?? 5;

    schedule = buildCardSchedule({
      amount,
      purchaseDate,
      statementDay,
      paymentDay,
      installments: input.installments,
      // Misma regla que el formulario de la compra: si al comprar vas a deber
      // intereses, el plan tiene que mostrarlos.
      annualRateEa: purchaseRateEa(input.installments),
    });
    firstPaymentDate = schedule[0]?.paymentDate ?? null;
    lastPaymentDate = schedule[schedule.length - 1]?.paymentDate ?? null;
    monthlyPayment = schedule[0]?.amount ?? amount;
    reserved = amount;
    afterPurchase = context.liquid;
    emergencyAfterMonths =
      context.monthlyExpenses > 0
        ? Math.max(0, context.liquid - reserved) / context.monthlyExpenses
        : 99;
    canPayNow = true;
    canCoverByTarget = context.liquid >= amount;
    creditAvailable = card?.creditLimit
      ? Math.max(0, card.creditLimit - Math.abs(card.balance))
      : null;

    // Un solo motor: el saldo proyectado a cada cuota, con ingresos y
    // obligaciones de fecha real.
    const series = projectSeries(
      context,
      schedule.map((row) => ({
        date: row.paymentDate,
        label: schedule.length > 1 ? `Cuota ${row.index}` : "Pago único",
        amount: row.amount,
      })),
    );
    if (firstPaymentDate) projection = series.at.get(firstPaymentDate) ?? null;
    if (lastPaymentDate && lastPaymentDate !== firstPaymentDate) {
      finalProjection = series.at.get(lastPaymentDate) ?? null;
    }
    minProjection = series.min;

    if (missingCycle) {
      score -= 10;
      reasons.push({
        tone: "warning",
        text: "La tarjeta no tiene fecha de corte y pago configuradas. Usé corte día 15 y pago día 5 como referencia; edítala en Ajustes → Cuentas.",
      });
    }

    if (creditAvailable !== null && amount > creditAvailable) {
      verdict = "risky";
      score -= 30;
      reasons.push({
        tone: "negative",
        text: `La compra supera tu cupo disponible en la tarjeta (${formatMoney(creditAvailable)}).`,
      });
    }

    if (canCoverByTarget) {
      reasons.push({
        tone: "positive",
        text: `Tienes el respaldo para apartar ${formatMoney(amount)} sin gastar liquidez hoy.`,
      });
    } else {
      if (verdict === "recommended") verdict = "tight";
      score -= 20;
      reasons.push({
        tone: "warning",
        text: `Hoy no tienes el respaldo completo (${formatMoney(amount)}). La tarjeta te da tiempo, pero quedarías comprometido con cuotas futuras.`,
      });
    }

    // El riesgo se mide con el saldo proyectado, no con un promedio mensual:
    // es el mismo número que muestra el bloque "Con cuánta plata quedarías".
    if (minProjection.balance < 0 && minProjection.date) {
      verdict = "risky";
      score -= 40;
      reasons.push({
        tone: "negative",
        text: `Tu saldo proyectado llega a ${formatMoney(minProjection.balance)} el ${formatDate(
          minProjection.date,
          "d MMM",
        )}: las cuotas no caben en tu flujo real.`,
      });
    }

    if (emergencyAfterMonths < 1) {
      verdict = "risky";
      score -= 30;
      reasons.push({
        tone: "negative",
        text: "Si apartas el valor completo, te quedarías sin colchón de emergencia.",
      });
    } else if (emergencyAfterMonths < context.emergencyMonths) {
      if (verdict === "recommended") verdict = "tight";
      score -= 15;
      reasons.push({
        tone: "warning",
        text: `Tu colchón bajaría a ${emergencyAfterMonths.toFixed(1)} meses (meta: ${context.emergencyMonths}).`,
      });
    } else {
      reasons.push({
        tone: "positive",
        text: `Tu colchón se mantiene en ${emergencyAfterMonths.toFixed(1)} meses.`,
      });
    }

    reasons.push({
      tone: "info",
      text:
        schedule.length > 1
          ? `Se difiere en ${schedule.length} cuotas de ${formatMoney(monthlyPayment)}; la primera vence el ${formatDate(firstPaymentDate ?? "", "d MMM")} y la última el ${formatDate(lastPaymentDate ?? "", "d MMM")}.`
          : `Pago único el ${formatDate(firstPaymentDate ?? "", "d MMM")}. Sin intereses si pagas a tiempo.`,
    });

    if (context.maxDebtRate >= 24 && context.totalDebt > 0) {
      if (verdict === "recommended") verdict = "tight";
      score -= 10;
      reasons.push({
        tone: "warning",
        text: `Tienes deuda al ${context.maxDebtRate.toFixed(1)}% EA. Pagar esa deuda primero suele rendir más que una compra.`,
      });
    }

    if (
      input.targetDate &&
      context.nextSalaryDate &&
      input.targetDate < context.nextSalaryDate &&
      !canCoverByTarget
    ) {
      if (verdict === "recommended") verdict = "tight";
      score -= 5;
      reasons.push({
        tone: "warning",
        text: `La compra es antes de tu próximo pago (${context.nextSalaryDate}); considera moverla después.`,
      });
    }
  } else {
    afterPurchase = context.liquid - amount;
    emergencyAfterMonths =
      context.monthlyExpenses > 0
        ? Math.max(0, afterPurchase) / context.monthlyExpenses
        : 99;
    canPayNow = amount <= availableNow;
    const series = projectSeries(context, [
      { date: purchaseDate, label: "Esta compra", amount },
    ]);
    projection = series.at.get(purchaseDate) ?? null;
    minProjection = series.min;
    // Cubrirlo "para esa fecha" = el saldo proyectado no llega negativo.
    canCoverByTarget = minProjection.balance >= 0;

    if (afterPurchase < 0) {
      verdict = "risky";
      score -= 50;
      reasons.push({
        tone: "negative",
        text: `Te faltarían ${formatMoney(Math.abs(afterPurchase))} para pagarlo con tu saldo actual.`,
      });
    }

    if (!canPayNow) {
      if (canCoverByTarget) {
        if (verdict === "recommended") verdict = "tight";
        score -= 20;
        reasons.push({
          tone: "warning",
          text: `Hoy no te alcanza sin tocar el próximo mes. Con tu flujo libre podrías cubrirlo hacia ${formatDate(purchaseDate, "d MMM")}.`,
        });
      } else {
        verdict = "risky";
        score -= 35;
        const gap = amount - availableNow;
        monthsToSave = freeThisMonth > 0 ? Math.ceil(gap / freeThisMonth) : null;
        reasons.push({
          tone: "negative",
          text: monthsToSave
            ? `No te alcanza para esa fecha. Ahorrando tu excedente, tardarías ~${monthsLabel(monthsToSave)}.`
            : "No te alcanza para esa fecha y no tienes excedente mensual para ahorrarlo.",
        });
        suggestedDate = context.nextSalaryDate;
      }
    } else {
      reasons.push({
        tone: "positive",
        text: "Puedes pagarlo hoy sin comprometer el próximo mes.",
      });
    }

    if (afterPurchase >= 0) {
      reasons.push({
        tone: "info",
        text: `Después de la compra te quedarían ${formatMoney(afterPurchase)} líquidos.`,
      });
    }

    if (emergencyAfterMonths < 1) {
      verdict = "risky";
      score -= 30;
      reasons.push({
        tone: "negative",
        text: "Te quedarías sin colchón de emergencia.",
      });
    } else if (emergencyAfterMonths < context.emergencyMonths) {
      if (verdict === "recommended") verdict = "tight";
      score -= 15;
      reasons.push({
        tone: "warning",
        text: `Tu colchón quedaría en ${emergencyAfterMonths.toFixed(1)} meses (meta: ${context.emergencyMonths}).`,
      });
    } else {
      reasons.push({
        tone: "positive",
        text: `Tu colchón se mantiene en ${emergencyAfterMonths.toFixed(1)} meses.`,
      });
    }

    if (context.maxDebtRate >= 24 && context.totalDebt > 0) {
      if (verdict === "recommended") verdict = "tight";
      score -= 10;
      reasons.push({
        tone: "warning",
        text: `Tienes deuda al ${context.maxDebtRate.toFixed(1)}% EA. Pagar esa deuda primero suele rendir más.`,
      });
    }
  }

  const impactPct = freeThisMonth > 0 ? (amount / freeThisMonth) * 100 : 100;
  if (impactPct > 100) {
    score -= 15;
    reasons.push({
      tone: "warning",
      text: `La compra equivale al ${impactPct.toFixed(0)}% de tu dinero libre mensual.`,
    });
  } else if (impactPct > 50) {
    score -= 8;
    reasons.push({
      tone: "info",
      text: `Usa el ${impactPct.toFixed(0)}% de tu dinero libre mensual.`,
    });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  if (verdict === "recommended" && score < 60) verdict = "tight";
  if (verdict === "tight" && score < 35) verdict = "risky";

  // Frase que explica, en una línea, por qué es o no viable.
  const summary =
    input.method === "credit_card"
      ? verdict === "recommended"
        ? `Es viable: puedes respaldar ${formatMoney(reserved)} sin gastar tu liquidez y cubrirla ${
            schedule.length > 1
              ? `en ${schedule.length} cuotas de ${formatMoney(monthlyPayment)} (primera el ${
                  firstPaymentDate ? formatDate(firstPaymentDate, "d MMM") : "—"
                })`
              : `en un pago el ${firstPaymentDate ? formatDate(firstPaymentDate, "d MMM") : "—"}`
          }.`
        : verdict === "tight"
          ? "Posible, pero ajustado: revisa tu colchón o que las cuotas no se crucen con tu flujo."
          : "No recomendado: el cupo de la tarjeta o tu flujo no alcanzan para cubrir las cuotas."
      : verdict === "recommended"
        ? `Es viable: tienes capacidad de liquidación y después de pagar te quedarían ${formatMoney(afterPurchase)}.`
        : verdict === "tight"
          ? `Posible hacia ${formatDate(purchaseDate, "d MMM")}: hoy no te alcanza sin tocar el próximo mes.`
          : monthsToSave
            ? `No recomendado para esa fecha: tendrías que ahorrar ~${monthsLabel(monthsToSave)}.`
            : "No recomendado: no te alcanza y no tienes excedente mensual para ahorrarlo.";

  return {
    amount,
    method: input.method,
    verdict,
    verdictLabel:
      verdict === "recommended"
        ? "Recomendado"
        : verdict === "tight"
          ? "Ajustado"
          : "No recomendado",
    score,
    purchaseDate,
    schedule,
    firstPaymentDate,
    lastPaymentDate,
    monthlyPayment,
    reserved,
    availableNow,
    availableAfterReserve: availableNow - reserved,
    freeThisMonth,
    afterPurchase,
    emergencyAfterMonths,
    impactPct,
    canPayNow,
    canCoverByTarget,
    monthsToSave,
    suggestedDate,
    creditAvailable,
    reasons,
    summary,
    projection,
    finalProjection,
  };
}

export type WishlistPlanItem = {
  id: number;
  name: string;
  amount: number;
  targetDate: string | null;
  method: "cash" | "credit_card";
  installments: number;
  card?: WishlistCardInfo | null;
};

export type WishlistPlanEvaluation = {
  total: number;
  count: number;
  cashTotal: number;
  cardTotal: number;
  reservedTotal: number;
  outflows: Array<{ date: string; amount: number; label: string }>;
  minBalance: number;
  minBalanceDate: string | null;
  verdict: "recommended" | "tight" | "risky";
  score: number;
  reasons: WishlistReason[];
  /** Saldo proyectado al primer pago del plan. */
  projection: WishlistProjection | null;
  /** Saldo proyectado al último pago del plan. */
  finalProjection: WishlistProjection | null;
};

/**
 * Salidas del plan con sus fechas: de contado en la fecha objetivo y con tarjeta
 * en las cuotas del ciclo real (compra → corte → pago) con la tasa de la compra.
 * Sin fecha objetivo, la compra es hoy. Montos positivos. La usan el plan y la
 * proyección, para que las dos vean las mismas cuotas.
 */
export function wishlistPlanOutflows(
  items: WishlistPlanItem[],
  today: string,
): {
  outflows: Array<{ date: string; amount: number; label: string; itemId: number }>;
  cashTotal: number;
  cardTotal: number;
  reservedTotal: number;
} {
  const outflows: Array<{ date: string; amount: number; label: string; itemId: number }> = [];
  let cashTotal = 0;
  let cardTotal = 0;
  let reservedTotal = 0;

  for (const item of items) {
    const amount = Math.max(0, item.amount);
    if (amount <= 0) continue;
    if (item.method === "credit_card") {
      cardTotal += amount;
      reservedTotal += amount;
      const card = item.card;
      const schedule = buildCardSchedule({
        amount,
        purchaseDate: item.targetDate || today,
        statementDay: card?.statementDay ?? 15,
        paymentDay: card?.paymentDay ?? 5,
        installments: item.installments,
        annualRateEa: purchaseRateEa(item.installments),
      });
      for (const row of schedule) {
        outflows.push({
          date: row.paymentDate,
          amount: row.amount,
          label: `${item.name} (cuota ${row.index})`,
          itemId: item.id,
        });
      }
    } else {
      cashTotal += amount;
      outflows.push({ date: item.targetDate || today, amount, label: item.name, itemId: item.id });
    }
  }

  outflows.sort((a, b) => a.date.localeCompare(b.date));
  return { outflows, cashTotal, cardTotal, reservedTotal };
}

/** Evalúa el plan completo sumando todas las salidas por fecha. */
export function evaluateWishlistPlan(
  context: WishlistContext,
  items: WishlistPlanItem[],
): WishlistPlanEvaluation {
  const freeThisMonth = context.freeThisMonth;
  const { outflows, cashTotal, cardTotal, reservedTotal } = wishlistPlanOutflows(items, context.today);

  // Mismo motor que cada compra individual: saldo proyectado con fechas reales.
  const series = projectSeries(context, outflows);
  const minBalance = series.min.balance;
  const minBalanceDate = series.min.date;

  const total = cashTotal + cardTotal;
  let verdict: "recommended" | "tight" | "risky" = "recommended";
  let score = 100;
  const reasons: WishlistReason[] = [];

  if (items.length === 0) {
    return {
      total: 0,
      count: 0,
      cashTotal: 0,
      cardTotal: 0,
      reservedTotal: 0,
      outflows: [],
      minBalance: context.liquid,
      minBalanceDate: null,
      verdict: "recommended",
      score: 100,
      reasons: [{ tone: "info", text: "Aún no tienes compras en el plan." }],
      projection: null,
      finalProjection: null,
    };
  }

  if (minBalance < 0) {
    verdict = "risky";
    score -= 50;
    reasons.push({
      tone: "negative",
      text: `Si compras todo el plan, el saldo proyectado se pone en negativo (${formatMoney(minBalance)}) alrededor del ${formatDate(minBalanceDate ?? "", "d MMM")}.`,
    });
  }

  if (reservedTotal > 0) {
    if (reservedTotal > context.liquid) {
      verdict = "risky";
      score -= 30;
      reasons.push({
        tone: "negative",
        text: `Para respaldar las compras con tarjeta necesitarías apartar ${formatMoney(reservedTotal)}, más de tu liquidez actual.`,
      });
    } else if (reservedTotal > context.liquid * 0.5) {
      if (verdict === "recommended") verdict = "tight";
      score -= 15;
      reasons.push({
        tone: "warning",
        text: `Apartarías ${formatMoney(reservedTotal)} de tarjetas: más de la mitad de tu liquidez.`,
      });
    } else {
      reasons.push({
        tone: "info",
        text: `Apartarías ${formatMoney(reservedTotal)} para respaldar las compras con tarjeta.`,
      });
    }
  }

  if (total > Math.max(0, freeThisMonth) * 3 && freeThisMonth > 0) {
    if (verdict === "recommended") verdict = "tight";
    score -= 10;
    reasons.push({
      tone: "warning",
      text: `El plan equivale a ${(total / freeThisMonth).toFixed(1)} meses de tu dinero libre.`,
    });
  }

  reasons.unshift({
    tone: "info",
    text: `${items.length} compra${items.length === 1 ? "" : "s"} por ${formatMoney(total)} (${formatMoney(cashTotal)} en efectivo/débito y ${formatMoney(cardTotal)} con tarjeta).`,
  });

  // Proyección sumando el plan completo.
  const firstDate = outflows[0]?.date ?? null;
  const lastDate = outflows[outflows.length - 1]?.date ?? null;
  const projection = firstDate ? series.at.get(firstDate) ?? null : null;
  const finalProjection =
    lastDate && lastDate !== firstDate ? series.at.get(lastDate) ?? null : null;

  score = Math.max(0, Math.min(100, Math.round(score)));
  if (verdict === "recommended" && score < 60) verdict = "tight";
  if (verdict === "tight" && score < 35) verdict = "risky";

  return {
    total,
    count: items.length,
    cashTotal,
    cardTotal,
    reservedTotal,
    outflows,
    minBalance,
    minBalanceDate,
    verdict,
    score,
    reasons,
    projection,
    finalProjection,
  };
}
