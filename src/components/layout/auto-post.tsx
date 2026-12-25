"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { autoPostDue } from "@/lib/actions/recurring";

/**
 * Al abrir la app (carga completa de página, una vez por día y pestaña):
 * asegura la regla del sueldo y registra lo vencido — nómina, arriendo,
 * servicios… Lo que se registró se dice en un toast, no en silencio: si algo
 * no pasó, se borra el movimiento o se marca "ya pagué este mes".
 */
export function AutoPost() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // En desarrollo React monta dos veces: esto evita una segunda llamada.
  const started = useRef(false);

  useEffect(() => {
    const day = new Date().toLocaleDateString("sv-SE"); // yyyy-mm-dd local
    const key = `finanzas:auto-post:${day}`;
    if (started.current || sessionStorage.getItem(key)) return;
    started.current = true;
    startTransition(async () => {
      try {
        const result = await autoPostDue();
        // El día queda hecho solo si funcionó: si no, se reintenta al recargar.
        if (!result.ok) {
          toast.error("No se pudieron registrar los pendientes");
          return;
        }
        sessionStorage.setItem(key, "1");
        if (result.data && result.data.posted > 0) {
          const labels = result.data.labels;
          const shown = labels.slice(0, 3).join(" · ");
          toast.success(
            `Registrado automáticamente: ${shown}${labels.length > 3 ? ` y ${labels.length - 3} más` : ""}`,
          );
          router.refresh();
        }
      } catch (error) {
        // El arranque de la página no puede morir por un auto-registro fallido.
        console.error(error);
        toast.error("No se pudieron registrar los pendientes");
      }
    });
    // Una sola vez por montaje: el guard de sessionStorage es por día.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
