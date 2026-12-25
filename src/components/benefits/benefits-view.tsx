"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, Gift, Landmark, Link2, Save, TrendingUp, X } from "lucide-react";
import { toast } from "sonner";
import { updateSettings } from "@/lib/actions/settings";
import { linkPrimaReceipt, unlinkPrimaReceipt } from "@/lib/actions/benefits";
import { formatMoney } from "@/lib/finance/money";
import { formatDate, todayISO } from "@/lib/finance/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/stat-card";
import type { getBenefits } from "@/lib/queries";

type Benefits = ReturnType<typeof getBenefits>;
type PrimaRow = Benefits["prima"][number];

/** Un pago de prima: lo que se espera, o el movimiento con que llegó. */
function PrimaPayment({
  event,
  candidates,
}: {
  event: PrimaRow;
  candidates: Benefits["primaCandidates"];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [linking, setLinking] = useState(false);
  const [choice, setChoice] = useState(String(candidates[0]?.id ?? ""));
  const semester = { year: event.year, half: event.half };

  function run(action: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error ?? "No se pudo guardar");
        return;
      }
      toast.success(done);
      setLinking(false);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2 py-2.5 text-xs first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="font-medium">
            {formatDate(event.received?.date ?? event.date, "d MMM yyyy")}
          </span>
          <Badge tone="muted">{event.half === 1 ? "1er semestre" : "2º semestre"} {event.year}</Badge>
          {event.received ? <Badge tone="positive">Recibida</Badge> : null}
        </span>
        <span className="flex items-center gap-2 text-muted-foreground">
          {event.received ? (
            <>
              <span className="truncate text-[10px]">{event.received.description || "Ingreso"}</span>
              <span className="tabular font-medium text-foreground">
                {formatMoney(event.received.amount)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label="Desvincular"
                title="Volver a esperarla (el movimiento no se borra)"
                disabled={pending}
                onClick={() => run(() => unlinkPrimaReceipt(semester), "La prima vuelve a esperarse")}
              >
                <X className="h-3 w-3" />
              </Button>
            </>
          ) : (
            <>
              <span className="text-[10px]">{event.days} días</span>
              <span className="tabular font-medium text-foreground">
                {formatMoney(event.amount)}
              </span>
              {event.linkable && !linking ? (
                <Button variant="outline" size="sm" className="h-6 px-2 text-[10px]" onClick={() => setLinking(true)}>
                  <Link2 className="h-3 w-3" />
                  Ya la recibí
                </Button>
              ) : null}
            </>
          )}
        </span>
      </div>
      {linking ? (
        candidates.length === 0 ? (
          <p className="rounded-xl border border-border bg-background/40 px-3 py-2 text-[11px] text-muted-foreground">
            Primero registra el ingreso en Movimientos y vuelve aquí para vincularlo.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background/40 px-3 py-2">
            <span className="text-[11px] text-muted-foreground">¿Con qué ingreso llegó?</span>
            <Select
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              className="h-7 min-w-0 flex-1 text-[11px]"
            >
              {candidates.map((movement) => (
                <option key={movement.id} value={movement.id}>
                  {formatDate(movement.date, "d MMM")} · {movement.description || "Ingreso"} ·{" "}
                  {formatMoney(movement.amount)} · {movement.account_name}
                </option>
              ))}
            </Select>
            <Button
              size="sm"
              className="h-7"
              disabled={pending || !choice}
              onClick={() =>
                run(
                  () => linkPrimaReceipt({ ...semester, transactionId: Number(choice) }),
                  "Prima vinculada: el calendario ya no la espera",
                )
              }
            >
              <Check className="h-3 w-3" />
              Vincular
            </Button>
            <Button variant="ghost" size="sm" className="h-7" onClick={() => setLinking(false)}>
              Cancelar
            </Button>
          </div>
        )
      ) : null}
    </div>
  );
}

export function BenefitsView({ benefits }: { benefits: Benefits }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [startDate, setStartDate] = useState(benefits.benefits.startDate ?? "");

  function save() {
    startTransition(async () => {
      const result = await updateSettings({
        job_start_date: /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : "",
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Fecha de ingreso actualizada");
      router.refresh();
    });
  }

  const configured = Boolean(benefits.benefits.startDate);
  const next = benefits.upcoming[0] ?? null;
  const cesantias = benefits.cesantias;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Tu fecha de ingreso</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            La prima y las cesantías son proporcionales al tiempo trabajado: con la fecha de ingreso
            la app calcula cuánto te toca en cada semestre, en vez de asumir el año completo.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Field label="Fecha en que empezaste" hint="Año y mes bastan; el día afina el prorrateo.">
              <Input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
            </Field>
          </div>
          <Button onClick={save} disabled={pending} className="shrink-0">
            <Save className="h-3.5 w-3.5" />
            Guardar
          </Button>
        </CardContent>
      </Card>

      {!configured ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          Ingresa tu fecha de arriba para calcular prima y cesantías.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Próxima prima"
              value={next ? formatDate(next.date, "d MMM yyyy") : "—"}
              icon={CalendarClock}
              accent="info"
              hint={
                next ? (
                  <span className="truncate">
                    {formatMoney(next.amount)} · {next.days} días trabajados
                  </span>
                ) : (
                  <span>Fuera del rango visto (15 meses)</span>
                )
              }
            />
            <StatCard
              label={`Prima de ${benefits.asOf.slice(0, 4)}`}
              value={formatMoney(benefits.primaYear)}
              icon={Gift}
              accent="positive"
              hint={<span>Los dos semestres del año; lo ya recibido, por lo que llegó</span>}
            />
            <StatCard
              label="Cesantías acumuladas"
              value={formatMoney(cesantias?.totalAccrued ?? 0)}
              icon={Landmark}
              accent="warning"
              hint={<span>En el fondo, no en tu cuenta</span>}
            />
            <StatCard
              label="Próxima consignación"
              value={cesantias ? formatDate(cesantias.nextConsignDate, "d MMM") : "—"}
              icon={TrendingUp}
              hint={<span>Plazo legal: 28 de febrero del año siguiente</span>}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Prima de servicios</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Un mes de salario por año trabajado, pagado en dos partes. Los que faltan están en tu
                calendario y en las proyecciones del plan de compras. Cuando te llegue, vincúlala al
                ingreso que registraste: deja de esperarse y cuenta por lo que llegó.
              </p>
            </CardHeader>
            <CardContent>
              {benefits.prima.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No hay pagos en los próximos 15 meses con esta fecha de ingreso.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-border/60">
                  {benefits.prima.map((event) => (
                    <PrimaPayment
                      key={`${event.year}-${event.half}`}
                      event={event}
                      candidates={benefits.primaCandidates}
                    />
                  ))}
                </div>
              )}
              <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
                El día de pago sigue el día de tu nómina
                {benefits.salaryDay
                  ? ` (día ${benefits.salaryDay})`
                  : " · sin día de nómina definido, se usa el día 20"}
                . Si tu empleador paga otro día, cámbialo en Ajustes → Sueldo: la prima se mueve con él.
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                Un semestre empezado después del pago de junio se cobra junto con el siguiente: no se
                pierde, se atrasa.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cesantías</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Un mes de salario por año, acumulado día a día y consignado una vez al año.
              </p>
            </CardHeader>
            <CardContent>
              {cesantias ? (
                <>
                  <div className="flex flex-col divide-y divide-border/60">
                    {[...cesantias.years].reverse().map((year) => (
                      <div
                        key={year.year}
                        className="flex items-center justify-between gap-2 py-2.5 text-xs first:pt-0 last:pb-0"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="font-medium">{year.year}</span>
                          {year.year === cesantias.year ? (
                            <Badge tone="info">año en curso, hasta hoy</Badge>
                          ) : (
                            <Badge tone="muted">consignadas el 28 feb {year.year + 1}</Badge>
                          )}
                        </span>
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <span className="text-[10px]">{year.days} días</span>
                          <span className="tabular font-medium text-foreground">
                            {formatMoney(year.amount)}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-sm">
                    <span className="font-medium">Total acumulado</span>
                    <span className="tabular font-semibold">
                      {formatMoney(cesantias.totalAccrued)}
                    </span>
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                    Esta plata <span className="font-medium text-foreground">no</span> suma a tu
                    liquidez ni al saldo de ninguna cuenta, y no aparece en el calendario: está en el
                    fondo de cesantías y no es tuya hasta que la retiras o la consignas a vivienda.
                    Los rendimientos que paga el fondo tampoco están contados (la app no los conoce).
                  </p>
                  <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                    En renta son <span className="font-medium text-foreground">exentas</span> (art. 206
                    num. 4 del Estatuto Tributario) mientras tu ingreso mensual promedio no pase de 350
                    UVT. Por eso no entran al cálculo de impuestos de esta app.
                  </p>
                </>
              ) : null}
            </CardContent>
          </Card>
        </>
      )}

      <p className="text-[10px] leading-relaxed text-muted-foreground">
        Hoy es {formatDate(todayISO(), "d MMM yyyy")}. Base de cálculo: tu salario bruto configurado
        ({formatMoney(benefits.benefits.grossMonthly)}), que es la base legal de ambas prestaciones.
      </p>
    </div>
  );
}
