"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save } from "lucide-react";
import { toast } from "sonner";
import type { FamilyMember } from "@/lib/types";
import { saveFamilyMember } from "@/lib/actions/family";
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

export function FamilyMemberDialog({
  initial,
  trigger,
}: {
  initial?: FamilyMember | null;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial?.name ?? "");
  const [relationship, setRelationship] = useState(initial?.relationship ?? "");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setRelationship(initial?.relationship ?? "");
  }, [open, initial]);

  function submit() {
    if (!name.trim()) {
      toast.error("Escribe un nombre");
      return;
    }
    startTransition(async () => {
      const result = await saveFamilyMember({
        id: initial?.id,
        name,
        relationship: relationship || null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(initial ? "Familiar actualizado" : "Familiar agregado");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm">
            <Plus className="h-3.5 w-3.5" />
            Nuevo familiar
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{initial ? "Editar familiar" : "Nuevo familiar"}</DialogTitle>
          <DialogDescription>
            Agrega a las personas con las que compartes gastos o tienes préstamos.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Field label="Nombre">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ej. Mamá"
              maxLength={60}
            />
          </Field>
          <Field label="Parentesco (opcional)">
            <Input
              value={relationship}
              onChange={(event) => setRelationship(event.target.value)}
              placeholder="Ej. Madre, hermano, primo…"
              maxLength={40}
            />
          </Field>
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
