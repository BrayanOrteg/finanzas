"use client";

import {
  Banknote,
  Briefcase,
  Building2,
  Car,
  CircleEllipsis,
  CreditCard,
  Gamepad2,
  GraduationCap,
  HandCoins,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  LineChart,
  PawPrint,
  PiggyBank,
  Receipt,
  Repeat,
  ShoppingBag,
  ShoppingBasket,
  TrendingUp,
  Users,
  UtensilsCrossed,
  Wallet,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = {
  Banknote,
  Briefcase,
  Building2,
  Car,
  CircleEllipsis,
  CreditCard,
  Gamepad2,
  GraduationCap,
  HandCoins,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  LineChart,
  PawPrint,
  PiggyBank,
  Receipt,
  Repeat,
  ShoppingBag,
  ShoppingBasket,
  TrendingUp,
  Users,
  UtensilsCrossed,
  Wallet,
  Zap,
} as const;

export type IconName = keyof typeof ICONS;

export function CategoryIcon({
  name,
  className,
  color,
}: {
  name?: string | null;
  className?: string;
  color?: string | null;
}) {
  const Icon = (name && ICONS[name as IconName]) || CircleEllipsis;
  return (
    <Icon
      className={cn("h-4 w-4", className)}
      style={color ? { color, filter: "saturate(0.55)" } : undefined}
    />
  );
}

export function iconNames(): IconName[] {
  return Object.keys(ICONS) as IconName[];
}
