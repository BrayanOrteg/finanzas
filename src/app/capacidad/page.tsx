import { redirect } from "next/navigation";

// Capacidad vive ahora dentro de Proyección, en la sección "Crédito".
export default function CapacityPage() {
  redirect("/proyeccion#credito");
}
