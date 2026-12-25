/**
 * Bot de Telegram para Finanzas (long polling, sin dependencias extra).
 *
 * Uso:
 *   1. Crea .env.local con TELEGRAM_BOT_TOKEN=...
 *   2. pnpm bot
 *
 * Comandos:
 *   /gasto 25.000 mercado
 *   /ingreso 6500000 salario
 *   /saldo
 *   /deudas
 *   /familia
 *   /ayuda
 */

import fs from "node:fs";
import path from "node:path";

function loadEnvFile(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    const value = match[2].replace(/^["']|["']$/g, "");
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

loadEnvFile(path.join(process.cwd(), ".env.local"));
loadEnvFile(path.join(process.cwd(), ".env"));

const { db, lastId, tx } = await import("../src/lib/db");
const { formatMoney, parseAmountToCents } = await import("../src/lib/finance/money");
const { monthLabel, todayISO } = await import("../src/lib/finance/dates");
// Las mismas reglas de dinero que la app: dos implementaciones de "cuánto tengo"
// o "cuánto debo" siempre terminan dando números distintos a la misma hora.
const { getLiquidBalance, getMonthSummary, getDebtOverview, getFamilySummary } =
  await import("../src/lib/queries");

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const ALLOWED_CHAT = process.env.TELEGRAM_CHAT_ID ?? "";

if (!TOKEN) {
  console.error("Falta TELEGRAM_BOT_TOKEN. Crea .env.local con el token de @BotFather.");
  process.exit(1);
}

const API = `https://api.telegram.org/bot${TOKEN}`;

function setting(key: string, fallback = ""): string {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? fallback;
}

function defaultAccount() {
  return (
    (db
      .prepare(
        "SELECT id, name FROM accounts WHERE archived = 0 AND type IN ('cash','bank','savings') ORDER BY id LIMIT 1",
      )
      .get() as { id: number; name: string } | undefined) ??
    (db
      .prepare("SELECT id, name FROM accounts WHERE archived = 0 ORDER BY id LIMIT 1")
      .get() as { id: number; name: string } | undefined)
  );
}

function defaultCategory(kind: "income" | "expense") {
  const preferred = kind === "income" ? "Otros ingresos" : "Otros";
  return db
    .prepare(
      `SELECT id, name FROM categories
       WHERE kind = ? AND archived = 0
       ORDER BY (name = ?) DESC, id ASC
       LIMIT 1`,
    )
    .get(kind, preferred) as { id: number; name: string } | undefined;
}

function saveTransaction(type: "income" | "expense", amount: number, description: string) {
  const account = defaultAccount();
  if (!account) return { ok: false as const, error: "No hay cuentas. Crea una en la app." };
  const category = defaultCategory(type);
  const result = db
    .prepare(
      `INSERT INTO transactions
        (date, type, amount, account_id, category_id, scope, description, source)
       VALUES (?, ?, ?, ?, ?, 'personal', ?, 'telegram')`,
    )
    .run(
      todayISO(),
      type,
      amount,
      account.id,
      category?.id ?? null,
      description.slice(0, 200),
    );
  return {
    ok: true as const,
    id: lastId(result),
    account: account.name,
    category: category?.name ?? null,
  };
}

async function send(chatId: number | string, text: string) {
  try {
    const response = await fetch(`${API}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
    if (!response.ok) {
      console.error("Telegram no aceptó el mensaje:", response.status, await response.text());
    }
  } catch (error) {
    console.error("No se pudo enviar el mensaje:", error);
  }
}

const HELP = `💸 Finanzas · comandos

/gasto 25.000 mercado
/ingreso 6500000 salario
/saldo
/deudas
/familia
/ayuda

Los montos aceptan formato colombiano: 1.234.567 o 1234567.`;

async function handle(chatId: number, text: string, updateId: number) {
  const parts = text.trim().split(/\s+/);
  const command = (parts[0] ?? "").toLowerCase().replace(/@.*$/, "");
  const args = parts.slice(1);
  const month = todayISO().slice(0, 7);

  if (command === "/start" || command === "/ayuda" || command === "/help") {
    await send(chatId, HELP);
    return;
  }

  if (command === "/gasto" || command === "/ingreso") {
    const type = command === "/gasto" ? "expense" : "income";
    const amount = parseAmountToCents(args[0] ?? "");
    if (!amount || amount <= 0) {
      await send(chatId, `Uso: ${command} 25.000 descripción`);
      return;
    }
    const description =
      args.slice(1).join(" ").trim() || (type === "expense" ? "Gasto por Telegram" : "Ingreso por Telegram");
    const result = tx(() => {
      const saved = saveTransaction(type, amount, description);
      // El gasto y el reconocimiento viajan juntos: si el proceso se cae después
      // de insertar, Telegram no vuelve a entregar el mismo mensaje.
      if (saved.ok) ack(updateId);
      return saved;
    });
    if (!result.ok) {
      await send(chatId, `⚠️ ${result.error}`);
      return;
    }
    await send(
      chatId,
      `${type === "expense" ? "🔴 Gasto" : "🟢 Ingreso"} registrado\n` +
        `${formatMoney(amount)} · ${description}\n` +
        `Cuenta: ${result.account}${result.category ? ` · ${result.category}` : ""}`,
    );
    return;
  }

  if (command === "/saldo") {
    const summary = getMonthSummary(month);
    await send(
      chatId,
      `💰 Saldo líquido: ${formatMoney(getLiquidBalance())}\n\n` +
        `📅 ${monthLabel(month)}\n` +
        `Ingresos: ${formatMoney(summary.income)}\n` +
        `Gastos: ${formatMoney(summary.expenses)}\n` +
        `Flujo: ${formatMoney(summary.savings, { signed: true })}`,
    );
    return;
  }

  if (command === "/deudas") {
    const overview = getDebtOverview();
    const lines = [
      `💳 Deudas activas: ${overview.items.length}`,
      `Tu deuda: ${formatMoney(overview.myTotal)}`,
      `Cuota mensual (tuya): ${formatMoney(overview.totalPaymentMine)}`,
    ];
    if (overview.thirdPartyPrincipalTotal > 0) {
      lines.push(
        `Al banco: ${formatMoney(overview.totalBalance)} · de otros ${formatMoney(
          overview.thirdPartyPrincipalTotal,
        )}`,
      );
    }
    await send(chatId, lines.join("\n"));
    return;
  }

  if (command === "/familia") {
    const family = getFamilySummary();
    await send(
      chatId,
      `👨‍👩‍👧 Familia\n` +
        `Me deben: ${formatMoney(family.theyOweMeTotal)}\n` +
        `Yo debo: ${formatMoney(family.iOweThem)}\n` +
        `Neto: ${formatMoney(family.net, { signed: true })}`,
    );
    return;
  }

  await send(chatId, `No reconozco ese comando.\n\n${HELP}`);
}

/**
 * Offset de Telegram persistido en la base. En memoria, cualquier reinicio
 * (Ctrl+C, `./finanzas.sh restart`, suspender el portátil) hacía que Telegram
 * reentregara los mensajes ya procesados y el bot volviera a insertar los mismos
 * gastos. Se guarda junto con el movimiento, en la misma transacción, así que o
 * se registran los dos o no se registra ninguno.
 */
let offset = Number(setting("telegram_offset", "0")) || 0;

function ack(updateId: number) {
  offset = updateId + 1;
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('telegram_offset', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(String(offset));
}

async function poll() {
  console.log("Bot de Finanzas escuchando… (Ctrl+C para salir)");

  while (true) {
    try {
      const response = await fetch(
        `${API}/getUpdates?timeout=30&offset=${offset}&allowed_updates=${encodeURIComponent(
          JSON.stringify(["message"]),
        )}`,
        { signal: AbortSignal.timeout(40_000) },
      );
      if (!response.ok) {
        console.error("Telegram respondió", response.status, await response.text());
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        continue;
      }

      const data = (await response.json()) as {
        ok: boolean;
        error_code?: number;
        parameters?: { retry_after?: number };
        result?: Array<{
          update_id: number;
          message?: { chat: { id: number }; text?: string };
        }>;
      };

      // Telegram responde HTTP 200 con ok:false cuando hay límite de peticiones o
      // un token inválido; sin dormir aquí, el bucle se convierte en una tormenta
      // de reintentos que alarga el castigo (y no dice nada en el log).
      if (!data.ok) {
        const wait = data.parameters?.retry_after ?? 3;
        console.error("Telegram rechazó la petición:", data.error_code, "· espero", wait, "s");
        await new Promise((resolve) => setTimeout(resolve, wait * 1_000));
        continue;
      }

      for (const update of data.result ?? []) {
        const message = update.message;
        if (!message?.text) {
          ack(update.update_id);
          continue;
        }

        const allowed = ALLOWED_CHAT || setting("telegram_chat_id");
        // Sin chat autorizado el bot no obedece a nadie: un token de BotFather
        // filtrado no puede leer ni mover plata. Se responde el chat.id para
        // que el dueño pueda configurarlo.
        // Cada rechazo se reconoce: si no, getUpdates devuelve el mismo mensaje
        // al instante y el bot responde sin parar hasta que Telegram lo frena.
        if (!allowed) {
          ack(update.update_id);
          await send(
            message.chat.id,
            `⛔ El bot no tiene chat autorizado.\nTu chat ID es ${message.chat.id}.\n` +
              `Ponlo en TELEGRAM_CHAT_ID dentro de .env.local o en Ajustes → Bot / API.`,
          );
          continue;
        }
        if (String(message.chat.id) !== allowed) {
          ack(update.update_id);
          await send(message.chat.id, "⛔ Este bot es privado.");
          continue;
        }

        try {
          await handle(message.chat.id, message.text, update.update_id);
        } catch (error) {
          console.error(error);
          await send(message.chat.id, "⚠️ Ocurrió un error procesando el mensaje.");
        }
        // Comando de solo lectura: se reconoce al final, y re-procesarlo no hace daño.
        ack(update.update_id);
      }
    } catch (error) {
      console.error("Error de conexión:", error);
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
  }
}

await poll();
