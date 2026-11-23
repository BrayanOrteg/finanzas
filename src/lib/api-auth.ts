import { getSetting } from "@/lib/queries";

/**
 * Autorización de la API local.
 *
 * Se exige token SIEMPRE. Si la tabla `settings` llegara vacía o torcida (otra
 * base, un reset a mitad), abrir la puerta sería el peor fallo posible: esas
 * rutas leen la base entera (`/api/backup`) y escriben movimientos. El token se
 * genera solo al crear la base y se ve en Ajustes → Bot / API.
 *
 * Se acepta `Authorization: Bearer <token>` o `?token=<token>`; lo segundo existe
 * porque el navegador no puede poner cabeceras en un enlace de descarga.
 */
export function isAuthorized(request: Request): boolean {
  const token = getSetting("api_token");
  if (!token) return false;

  const header = request.headers.get("authorization") ?? "";
  if (header === `Bearer ${token}`) return true;

  try {
    const url = new URL(request.url);
    return url.searchParams.get("token") === token;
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
