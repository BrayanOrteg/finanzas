import * as React from "react";
import { cn } from "@/lib/utils";

type Variant = "default" | "secondary" | "outline" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex select-none items-center justify-center whitespace-nowrap font-mono font-medium uppercase tracking-[0.08em] transition-all duration-150 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background " +
  "disabled:pointer-events-none disabled:opacity-45";

const variants: Record<Variant, string> = {
  default:
    "border border-[#4a0a0e] bg-primary text-primary-foreground shadow-[2px_2px_0_#3a080a] hover:bg-[#c1272d] active:translate-y-px active:shadow-[1px_1px_0_#3a080a]",
  secondary:
    "border border-border-strong bg-muted text-foreground hover:bg-[#1f211a]",
  outline:
    "border border-border-strong bg-transparent text-foreground hover:bg-muted",
  ghost:
    "border border-transparent bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
  danger:
    "border border-negative/50 bg-negative/10 text-negative hover:bg-negative/20",
  subtle:
    "border border-border bg-card-elevated text-foreground hover:border-border-strong",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[10px] gap-1.5 rounded",
  md: "h-10 px-4 text-[11px] gap-2 rounded",
  lg: "h-11 px-5 text-xs gap-2 rounded",
  icon: "h-9 w-9 rounded",
};

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(base, variants[variant], sizes[size], className)}
      {...props}
    />
  ),
);
Button.displayName = "Button";
