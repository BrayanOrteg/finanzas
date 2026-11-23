"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Biohazard, Menu, Settings } from "lucide-react";
import { NAV_ITEMS } from "@/components/layout/nav";
import { TransactionDialog } from "@/components/transactions/transaction-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Account, Category, FamilyMember } from "@/lib/types";
import { cn } from "@/lib/utils";

export function Topbar({
  accounts,
  categories,
  familyMembers,
}: {
  accounts: Account[];
  categories: Category[];
  familyMembers: FamilyMember[];
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const current = NAV_ITEMS.find((item) => item.href === pathname);

  return (
    <header className="sticky top-0 z-20 border-b border-border-strong bg-[#0a0a0a]/95 backdrop-blur">
      <div className="tv-stripes h-1 w-full" />
      <div className="mx-auto flex h-14 w-full max-w-[1500px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menú"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <div className="min-w-0">
            <p className="tv-display truncate text-[15px] font-semibold uppercase tracking-[0.04em]">
              {current?.label ?? "Finanzas"}
            </p>
            <p className="tv-label hidden truncate text-[8px] text-muted-foreground sm:block">
              {current?.description ?? "Control personal"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="tv-stamp hidden items-center gap-1.5 px-2 py-0.5 text-[8px] text-positive md:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-positive" />
            Sistema local
          </span>
          <TransactionDialog
            accounts={accounts}
            categories={categories}
            familyMembers={familyMembers}
            trigger={
              <Button size="sm">
                <span className="text-sm leading-none">+</span>
                <span className="hidden sm:inline">Nuevo movimiento</span>
                <span className="sm:hidden">Nuevo</span>
              </Button>
            }
          />
          <Link
            href="/ajustes"
            aria-label="Ajustes"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground"
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded border-2 border-[#4a0a0e] bg-primary text-primary-foreground">
                <Biohazard className="h-4 w-4" />
              </span>
              <span className="tv-display text-base uppercase tracking-[0.05em]">Finanzas</span>
            </DialogTitle>
          </DialogHeader>
          <nav className="flex flex-col gap-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    "flex items-center gap-3 rounded px-3 py-2.5",
                    active
                      ? "bg-primary/12 text-foreground"
                      : "text-[#8f8a7a] hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className={cn("h-4 w-4", active ? "text-primary" : "")} />
                  <span className="tv-display text-[13px] font-medium uppercase tracking-[0.05em]">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </nav>
        </DialogContent>
      </Dialog>
    </header>
  );
}
