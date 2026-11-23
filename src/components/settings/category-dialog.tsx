"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";
import type { Category, CategoryKind } from "@/lib/types";
import { saveCategory } from "@/lib/actions/categories";
import { iconNames } from "@/components/ui/category-icon";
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
import { Field, Input, Select } from "@/components/ui/input";

const COLORS = ["#a51e24", "#c1272d", "#c9a13b", "#c9a13b", "#7a9b43", "#7a9b43", "#3e7d70", "#3e7d70", "#6e2a24", "#c1272d", "#8f8a7a", "#8f8a7a"];

export function CategoryDialog({
  initial,
  defaultKind = "expense",
  trigger,
}: {
  initial?: Category | null;
  defaultKind?: CategoryKind;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<CategoryKind>(initial?.kind ?? defaultKind);
  const [color, setColor] = useState(initial?.color ?? "#a51e24");
  const [icon, setIcon] = useState(initial?.icon ?? "CircleEllipsis");
  const [isFamily, setIsFamily] = useState(Boolean(initial?.is_family));
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setKind(initial?.kind ?? defaultKind);
    setColor(initial?.color ?? "#a51e24");
    setIcon(initial?.icon ?? "CircleEllipsis");
    setIsFamily(Boolean(initial?.is_family));
  }, [open, initial, defaultKind]);

  function submit() {
    if (!name.trim()) {
      toast.error("Escribe un nombre");
      return;
    }
    startTransition(async () => {
      const result = await saveCategory({
        id: initial?.id,
        name,
        kind,
        color,
        icon,
        isFamily,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(initial ? "Categoría actualizada" : "Categoría creada");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{initial ? "Editar categoría" : "Nueva categoría"}</DialogTitle>
          <DialogDescription>
            Las categorías agrupan tus movimientos y alimentan los presupuestos.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre">
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ej. Mascotas"
                maxLength={60}
              />
            </Field>
            <Field label="Tipo">
              <Select value={kind} onChange={(event) => setKind(event.target.value as CategoryKind)}>
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
              </Select>
            </Field>
          </div>
          <Field label="Ícono">
            <Select value={icon} onChange={(event) => setIcon(event.target.value)}>
              {iconNames().map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Color">
            <div className="flex flex-wrap gap-1.5">
              {COLORS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setColor(option)}
                  className={`h-7 w-7 rounded-lg border-2 transition-transform ${
                    color === option ? "scale-110 border-foreground" : "border-transparent"
                  }`}
                  style={{ background: option }}
                  aria-label={`Color ${option}`}
                />
              ))}
            </div>
          </Field>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={isFamily}
              onChange={(event) => setIsFamily(event.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--primary)]"
            />
            Usar por defecto para gastos familiares
          </label>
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
