import { db, lastId } from "@/lib/db";
import { getAccounts, getCategories, getTransactions } from "@/lib/queries";
import { isAuthorized, unauthorized } from "@/lib/api-auth";
import { todayISO } from "@/lib/finance/dates";
import { parseAmountToCents } from "@/lib/finance/money";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return unauthorized();

  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 30));
  const month = url.searchParams.get("month") ?? undefined;
  const typeValue = url.searchParams.get("type") ?? "";
  const type = ["income", "expense", "transfer"].includes(typeValue)
    ? (typeValue as "income" | "expense" | "transfer")
    : undefined;

  const result = getTransactions({
    month: month && /^\d{4}-\d{2}$/.test(month) ? month : undefined,
    type,
    limit,
  });

  return json(result);
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) return unauthorized();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const type = String(body.type ?? "");
  if (!["income", "expense", "transfer"].includes(type)) {
    return json({ error: "type debe ser income, expense o transfer" }, 400);
  }

  const amountCents =
    body.amountCents !== undefined && body.amountCents !== null
      ? Math.round(Number(body.amountCents))
      : parseAmountToCents(String(body.amount ?? ""));
  if (!amountCents || !Number.isFinite(amountCents) || amountCents <= 0) {
    return json({ error: "Monto inválido. Envía amount en pesos o amountCents." }, 400);
  }

  const accounts = getAccounts();
  if (!accounts.length) {
    return json({ error: "No hay cuentas creadas. Crea una en Ajustes." }, 400);
  }

  const account =
    (body.accountId !== undefined
      ? accounts.find((item) => item.id === Number(body.accountId))
      : undefined) ??
    accounts.find((item) => ["cash", "bank", "savings"].includes(item.type)) ??
    accounts[0];

  const toAccount =
    type === "transfer"
      ? (body.toAccountId !== undefined
          ? accounts.find((item) => item.id === Number(body.toAccountId))
          : undefined) ?? accounts.find((item) => item.id !== account.id)
      : null;

  if (type === "transfer" && (!toAccount || toAccount.id === account.id)) {
    return json({ error: "Transferencia requiere una cuenta destino distinta." }, 400);
  }

  const categories = getCategories();
  let category =
    body.categoryId !== undefined
      ? categories.find((item) => item.id === Number(body.categoryId))
      : undefined;
  if (!category && body.categoryName) {
    const wanted = String(body.categoryName).trim().toLowerCase();
    category = categories.find(
      (item) =>
        item.name.toLowerCase() === wanted &&
        item.kind === (type === "income" ? "income" : "expense"),
    );
  }
  if (type === "transfer") category = undefined;

  const date =
    typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : todayISO();
  const scope = body.scope === "family" ? "family" : "personal";
  const familyMemberId =
    scope === "family" && body.familyMemberId !== undefined
      ? Number(body.familyMemberId)
      : null;
  const source = body.source === "telegram" ? "telegram" : "manual";
  const description = String(body.description ?? "").slice(0, 200);
  const notes = body.notes ? String(body.notes).slice(0, 500) : null;
  // counted = false deja el movimiento como informativo (ya está en el saldo).
  // Las transferencias son dos piernas en una fila: siempre afectan ambos saldos.
  const counted = type === "transfer" ? 1 : body.counted === false || body.counted === 0 ? 0 : 1;

  const result = db
    .prepare(
      `INSERT INTO transactions
        (date, type, amount, account_id, to_account_id, category_id, family_member_id, scope, counted, description, notes, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      date,
      type,
      amountCents,
      account.id,
      toAccount?.id ?? null,
      category?.id ?? null,
      familyMemberId,
      scope,
      counted,
      description,
      notes,
      source,
    );

  const id = lastId(result);

  return json(
    {
      ok: true,
      id,
      transaction: {
        id,
        date,
        type,
        amount: amountCents,
        account: account.name,
        category: category?.name ?? null,
        description,
        counted: Boolean(counted),
      },
    },
    201,
  );
}
