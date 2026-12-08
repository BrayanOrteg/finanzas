"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setSharePayMode } from "@/lib/actions/debt-shares";
import type { DebtShare } from "@/lib/types";

/** Cómo se registran los pagos de esta persona en esta deuda. */
export function SharePayMode({ share }: { share: DebtShare }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  if (!share.debt_id) return null;

  const done: Record<DebtShare["pay_mode"], string> = {
    manual: "Manual: tú confirmas cada pago",
    auto: `Automático: cada cuota que venza se registra como pagada en ${share.card_name}`,
    free: "Sin cuotas: debe el total y abona cuando pueda",
  };

  function change(mode: DebtShare["pay_mode"]) {
    startTransition(async () => {
      const result = await setSharePayMode(share.id, mode);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(done[mode]);
      router.refresh();
    });
  }

  return (
    <select
      value={share.pay_mode}
      onChange={(event) => change(event.target.value as DebtShare["pay_mode"])}
      disabled={pending}
      aria-label={`Cómo paga ${share.member_name ?? "esta persona"} en ${share.debt_name ?? "la deuda"}`}
      className="h-6 cursor-pointer rounded-md border border-border bg-background px-1.5 text-[10px] text-muted-foreground"
    >
      <option value="manual">Pago manual</option>
      {share.card_id ? <option value="auto">Pago automático</option> : null}
      <option value="free">Sin cuotas</option>
    </select>
  );
}
