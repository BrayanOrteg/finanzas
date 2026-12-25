import { timingSafeEqual } from "node:crypto";
import { getSetting } from "@/lib/queries";

/** Comparación en tiempo constante para no filtrar el token por timing. */
export function sameToken(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Autorización de la API local.
 *
 * Se exige token SIEMPRE. Si la tabla `settings` llegara vacía o torcida (otra
 * base, un reset a mitad), abrir la puerta sería el peor fallo posible: esas
 * rutas leen la base entera (`/api/backup`) y escriben movimientos. El token se
 * genera solo al crear la base y se ve en Ajustes → Bot / API.
 *
 * Se acepta `Authorization: Bearer <token>` o `?token=<token>`. Ajustes ya no
 * usa el query: descarga con `fetch` y cabecera, para que el token no viaje en
 * la URL. El `?token=` se mantiene solo para uso externo (curl, scripts, bot) y
 * con un riesgo declarado: queda en el historial del navegador y en los logs del
 * servidor, así que úsalo únicamente en redes confiables.
 */
export function isAuthorized(request: Request): boolean {
  const token = getSetting("api_token");
  if (!token) return false;

  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Bearer ") && sameToken(header.slice("Bearer ".length), token)) {
    return true;
  }

  try {
    const url = new URL(request.url);
    const query = url.searchParams.get("token");
    return query !== null && sameToken(query, token);
  } catch {
    return false;
  }
}

export function unauthorized(): Response {
  return Response.json(
    { error: "No autorizado. Envía Authorization: Bearer <token>." },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
