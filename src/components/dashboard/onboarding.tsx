"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ArrowRight, Landmark, Sparkles, Wallet } from "lucide-react";
import { toast } from "sonner";
import { loadDemo } from "@/lib/actions/data";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function Onboarding() {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function handleDemo() {
    startTransition(async () => {
      const result = await loadDemo();
      if (result.ok) {
        toast.success("Datos de ejemplo cargados. Explora el dashboard.");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <Card className="relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-info/10 blur-3xl" />
        <div className="relative max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-primary">
            <Sparkles className="h-3 w-3" />
            Primer paso
          </span>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">
            Tus finanzas, claras y en tu computador.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Registra ingresos, gastos y deudas; mira cuánto puedes gastar, tu capacidad de
            endeudamiento y cómo será tu patrimonio en los próximos meses. Todo se guarda en un
            archivo local, sin cuentas ni nube.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              {
                step: "1",
                title: "Crea tus cuentas",
                text: "Efectivo, banco, ahorros, tarjetas y créditos.",
                icon: Landmark,
              },
              {
                step: "2",
                title: "Registra movimientos",
                text: "Manual, con plantillas o importando tu extracto CSV.",
                icon: Wallet,
              },
              {
                step: "3",
                title: "Decide con datos",
                text: "Presupuesto, capacidad de deuda y proyección a 12 meses.",
                icon: ArrowRight,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="rounded-xl border border-border bg-background/40 p-3.5">
                  <div className="flex items-center gap-2">
                    <span className="grid h-6 w-6 place-items-center rounded-lg bg-muted text-[10px] font-semibold text-primary">
                      {item.step}
                    </span>
                    <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                  </div>
                  <p className="mt-2 text-xs font-medium">{item.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{item.text}</p>
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button onClick={handleDemo} disabled={pending}>
              {pending ? "Cargando…" : "Cargar datos de ejemplo"}
            </Button>
            <Link
              href="/ajustes"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong px-4 text-sm font-medium transition-colors hover:bg-muted"
            >
              Crear mi primera cuenta
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-3 text-[10px] text-muted-foreground">
            Los datos de ejemplo se pueden borrar después desde Ajustes → Datos.
          </p>
        </div>
      </Card>
    </div>
  );
}
