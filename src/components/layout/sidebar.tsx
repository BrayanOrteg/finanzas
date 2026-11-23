"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Biohazard, ShieldCheck } from "lucide-react";
import { NAV_ITEMS } from "@/components/layout/nav";
import { cn } from "@/lib/utils";

export function Sidebar({ profileName }: { profileName: string }) {
  const pathname = usePathname();

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r-2 border-border-strong bg-[#0e0f0c] lg:flex">
      <div className="tv-stripes h-1.5 w-full shrink-0" />
      <div className="flex flex-1 flex-col px-3 py-5">
        <Link href="/" className="mb-7 flex items-center gap-2.5 px-2">
          <span className="grid h-10 w-10 place-items-center rounded border-2 border-[#4a0a0e] bg-primary text-primary-foreground shadow-[2px_2px_0_#4a0a0e]">
            <Biohazard className="h-5 w-5" />
          </span>
          <span>
            <span className="tv-display block text-base font-semibold tracking-[0.06em]">
              Finanzas
            </span>
            <span className="tv-label block text-[8px] text-muted-foreground">
              Control personal
            </span>
          </span>
        </Link>

        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group relative flex items-center gap-3 rounded px-3 py-2 transition-colors",
                  active
                    ? "bg-primary/12 text-foreground"
                    : "text-[#8f8a7a] hover:bg-[#1f211a] hover:text-foreground",
                )}
              >
                {active ? (
                  <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-primary" />
                ) : null}
                <Icon className={cn("h-4 w-4", active ? "text-primary" : "")} />
                <span className="tv-display text-[13px] font-medium uppercase tracking-[0.05em]">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="mt-4 rounded border-2 border-dashed border-border-strong bg-[#171914] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="tv-label flex items-center gap-1.5 text-[9px] font-medium text-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-positive" />
              Datos locales
            </span>
            <span className="tv-stamp px-1.5 py-0.5 text-[7px] text-negative">Sin nube</span>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">
            Todo vive en tu PC, en un archivo SQLite. Sin nube ni terceros.
          </p>
          {profileName ? (
            <p className="tv-label mt-2 border-t border-border pt-2 text-[8px] text-muted-foreground">
              Sesión de <span className="text-foreground">{profileName}</span>
            </p>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
