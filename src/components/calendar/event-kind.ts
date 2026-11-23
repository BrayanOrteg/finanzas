import {
  ArrowLeftRight,
  Banknote,
  Gift,
  CreditCard,
  Receipt,
  ShoppingBag,
  TrendingUp,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { CalendarEventKind } from "@/lib/finance/calendar";

export const EVENT_KIND: Record<
  CalendarEventKind,
  { dot: string; chip: string; icon: LucideIcon; label: string }
> = {
  salary: {
    dot: "bg-positive",
    chip: "bg-positive/10 text-positive",
    icon: Banknote,
    label: "Salario",
  },
  prima: {
    dot: "bg-positive",
    chip: "bg-positive/10 text-positive",
    icon: Gift,
    label: "Prima",
  },
  income: {
    dot: "bg-info",
    chip: "bg-info/10 text-info",
    icon: TrendingUp,
    label: "Ingreso",
  },
  expense: {
    dot: "bg-warning",
    chip: "bg-warning/10 text-warning",
    icon: Receipt,
    label: "Gasto",
  },
  debt: {
    dot: "bg-negative",
    chip: "bg-negative/10 text-negative",
    icon: CreditCard,
    label: "Deuda",
  },
  card: {
    dot: "bg-negative",
    chip: "bg-negative/10 text-negative",
    icon: CreditCard,
    label: "Tarjeta",
  },
  wishlist: {
    dot: "bg-primary",
    chip: "bg-primary/10 text-primary",
    icon: ShoppingBag,
    label: "Plan",
  },
  family: {
    dot: "bg-warning",
    chip: "bg-warning/10 text-warning",
    icon: Users,
    label: "Familia",
  },
  transfer: {
    dot: "bg-muted-foreground",
    chip: "bg-muted text-muted-foreground",
    icon: ArrowLeftRight,
    label: "Transferencia",
  },
};
