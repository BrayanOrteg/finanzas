import fs from "node:fs";
import { db, DB_PATH } from "@/lib/db";
import { isAuthorized, unauthorized } from "@/lib/api-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!isAuthorized(request)) return unauthorized();

  // VACUUM INTO es el respaldo nativo de SQLite: escribe una copia consistente
  // aunque otro proceso (el bot) esté escribiendo, e incorpora lo que todavía
  // vive en el -wal. Copiar el archivo .db a mano no lo hacía: los últimos
  // movimientos podían quedar fuera del respaldo.
  const tempPath = `${DB_PATH}.backup`;
  try {
    db.prepare("VACUUM INTO ?").run(tempPath);
    const file = fs.readFileSync(tempPath);
    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.sqlite3",
        "Content-Disposition": `attachment; filename="finanzas-${new Date()
          .toISOString()
          .slice(0, 10)}.db"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "No se pudo generar el respaldo de la base de datos" },
      { status: 500 },
    );
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
}
