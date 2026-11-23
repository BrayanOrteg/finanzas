"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Save, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { setAccountUnmodeledExclusion } from "@/lib/actions/accounts";
import { centsToInput, formatMoney, parseAmountToCents } from "@/lib/finance/money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";

const MODES = [
  { value: "all", label: "Todo mío" },
  { value: "part", label: "Una parte" },
  { value: "none", label: "Nada mío" },
] as const;

type Mode = (typeof MODES)[number]["value"];

export function UnmodeledDialog({
  accountId,
  accountName,
  balance,
  other,
  trigger,
}: {
  accountId: number;
  accountName: string;
  /** Saldo sin mapear (centavos). */
  balance: number;
  /** Parte marcada como que no te corresponde (centavos). */
  other: number;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("all");
  const [own, setOwn] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    if (other <= 0) {
      setMode("all");
      setOwn(centsToInput(balance));
    } else if (other >= balance) {
      setMode("none");
      setOwn("0");
    } else {
      setMode("part");
      setOwn(centsToInput(balance - other));
    }
  }, [open, balance, other]);

  const ownCents =
    mode === "all" ? balance : mode === "none" ? 0 : parseAmountToCents(own) ?? 0;
  const ownSafe = Math.max(0, Math.min(balance, ownCents));
  const excluded = Math.max(0, balance - ownSafe);
  const pct = balance > 0 ? (ownSafe / balance) * 100 : 0;

  function submit() {
    startTransition(async () => {
      const result = await setAccountUnmodeledExclusion(accountId, excluded);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Saldo sin mapear actualizado");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm" className="h-7 text-[10px]">
            <SlidersHorizontal className="h-3 w-3" />
            Ajustar
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Saldo sin mapear · {accountName}</DialogTitle>
          <DialogDescription>
            {formatMoney(balance)} que todavía no están detallados como deuda. Marca cuánto de
            esa plata te corresponde; el saldo del banco no cambia.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div>
            <p className="tv-label mb-1.5 text-[10px] text-muted-foreground">
              ¿Cuánto te corresponde?
            </p>
            <Segmented
              value={mode}
              onChange={(value) => {
                setMode(value);
                if (value === "all") setOwn(centsToInput(balance));
                if (value === "none") setOwn("0");
              }}
              options={MODES.map((item) => ({ value: item.value, label: item.label }))}
            />
          </div>

          {mode === "part" ? (
            <Field
              label="Me corresponde"
              hint={`${formatMoney(ownSafe)} de ${formatMoney(balance)} · ${pct.toFixed(1)} %`}
            >
              <Input
                value={own}
                onChange={(event) => setOwn(event.target.value)}
                inputMode="decimal"
                placeholder="0"
              />
            </Field>
          ) : null}

          <div className="rounded border border-border bg-[#0e0f0c] p-3 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Te corresponde</span>
              <span className="tabular font-medium text-foreground">{formatMoney(ownSafe)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-muted-foreground">No te corresponde</span>
              <span className="tabular font-medium text-negative">
                {formatMoney(excluded)}
              </span>
            </div>
          </div>

          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Esta plata seguirá apareciendo como <strong>saldo sin mapear</strong> y con su aviso.
            Solo cambia cuánto suma a tu deuda. Si después detallas esas compras como deudas,
            esta marca deja de aplicar.
          </p>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Guardando…" : <><Save className="h-4 w-4" /> Guardar</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
