import {
  ArrowLeftRight,
  CalendarDays,
  CreditCard,
  Gauge,
  Gift,
  LayoutDashboard,
  Receipt,
  Settings,
  ShoppingBag,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
};

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Resumen",
    icon: LayoutDashboard,
    description: "Tu mes de un vistazo",
  },
  {
    href: "/calendario",
    label: "Calendario",
    icon: CalendarDays,
    description: "Fechas de pago y flujo por día",
  },
  {
    href: "/movimientos",
    label: "Movimientos",
    icon: ArrowLeftRight,
    description: "Ingresos, gastos y transferencias",
  },
  {
    href: "/plan",
    label: "Plan de compras",
    icon: ShoppingBag,
    description: "Evalúa compras antes de hacerlas",
  },
  {
    href: "/presupuestos",
    label: "Presupuestos",
    icon: Target,
    description: "Límites por categoría",
  },
  {
    href: "/deudas",
    label: "Deudas",
    icon: CreditCard,
    description: "Amortización y plan de pago",
  },
  {
    href: "/capacidad",
    label: "Capacidad",
    icon: Gauge,
    description: "Cuánto puedes endeudarte",
  },
  {
    href: "/proyeccion",
    label: "Proyección",
    icon: TrendingUp,
    description: "Tu futuro a 12 meses",
  },
  {
    href: "/prestaciones",
    label: "Prestaciones",
    icon: Gift,
    description: "Prima y cesantías",
  },
  {
    href: "/impuestos",
    label: "Impuestos",
    icon: Receipt,
    description: "Renta y topes de declaración",
  },
  {
    href: "/familia",
    label: "Familia",
    icon: Users,
    description: "Préstamos y gastos compartidos",
  },
  {
    href: "/ajustes",
    label: "Ajustes",
    icon: Settings,
    description: "Cuentas, categorías y datos",
  },
];
