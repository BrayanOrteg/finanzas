import { db, DB_PATH } from "@/lib/db";
import { isAuthorized, unauthorized } from "@/lib/api-auth";
import { PAYMENT_DATES_KEY } from "@/lib/migrations/payment-dates";
import { ADOPTION_NOTICE_KEY, SYNC_PAUSED_KEY } from "@/lib/salary-rules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  // =, +, -, @ al inicio son una fórmula para Excel/LibreOffice, no texto: un
  // concepto del banco podría ejecutarse al abrir el archivo exportado.
  if (/^[=+\-@\t]/.test(text)) return `"'"${text.replace(/"/g, '""')}"`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * Ajustes que no son datos tuyos: el token de la API (un secreto), el avance del
 * bot y marcas internas de la app. Un respaldo no debe llevarlos.
 */
const PRIVATE_SETTINGS = [
  "api_token",
  "telegram_offset",
  PAYMENT_DATES_KEY,
  ADOPTION_NOTICE_KEY,
  SYNC_PAUSED_KEY,
];

/** Centavos guardados → pesos. El importador lee pesos, no centavos. */
function pesos(cents: unknown): string {
  const value = Number(cents ?? 0) / 100;
  return String(Math.round(value * 100) / 100);
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return unauthorized();

  const url = new URL(request.url);
  const format = url.searchParams.get("format") ?? "json";

  if (format === "csv") {
    const rows = db
      .prepare(
        `SELECT
           t.date AS fecha,
           t.type AS tipo,
           t.amount AS monto,
           -- shortcut: las transferencias salen sin signo (debito/credito en 0) porque el
           -- importador no crea transferencias (una fila, dos piernas). Si algún día hace
           -- falta reimportarlas, agregarle una columna 'tipo' con candidato a transfer.
           CASE WHEN t.type = 'expense' THEN t.amount END AS debito,
           CASE WHEN t.type = 'income' THEN t.amount END AS credito,
           a.name AS cuenta,
           ta.name AS cuenta_destino,
           c.name AS categoria,
           t.scope AS ambito,
           t.description AS descripcion,
           t.notes AS notas,
           t.source AS fuente
         FROM transactions t
         LEFT JOIN accounts a ON a.id = t.account_id
         LEFT JOIN accounts ta ON ta.id = t.to_account_id
         LEFT JOIN categories c ON c.id = t.category_id
         ORDER BY t.date ASC, t.id ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    const headers = [
      "fecha",
      "tipo",
      "monto",
      "debito",
      "credito",
      "cuenta",
      "cuenta_destino",
      "categoria",
      "ambito",
      "descripcion",
      "notas",
      "fuente",
    ];
    const lines = [headers.join(",")];
    for (const row of rows) {
      lines.push(
        headers
          .map((header) =>
            header === "monto" || header === "debito" || header === "credito"
              ? csvEscape(pesos(row[header]))
              : csvEscape(row[header]),
          )
          .join(","),
      );
    }

    return new Response(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="finanzas-movimientos-${new Date()
          .toISOString()
          .slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Todas las tablas, también las que se agreguen después: una lista fija se
  // quedaba atrás (faltaban el plan de compras y las deudas compartidas).
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as Array<{ name: string }>;
  const data: Record<string, unknown> = {};
  for (const { name } of tables) {
    data[name] =
      name === "settings"
        ? db
            .prepare(
              `SELECT * FROM settings WHERE key NOT IN (${PRIVATE_SETTINGS.map(() => "?").join(", ")})`,
            )
            .all(...PRIVATE_SETTINGS)
        : db.prepare(`SELECT * FROM "${name}"`).all();
  }

  return new Response(
    JSON.stringify(
      {
        app: "finanzas",
        exported_at: new Date().toISOString(),
        db_path: DB_PATH,
        tables: data,
      },
      null,
      2,
    ),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="finanzas-backup-${new Date()
          .toISOString()
          .slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    },
  );
}
