"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import type { Account, Category } from "@/lib/types";
import { MonthPicker } from "@/components/layout/month-picker";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function TransactionFilters({
  month,
  accounts,
  categories,
}: {
  month: string;
  accounts: Account[];
  categories: Category[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("q") ?? "");

  useEffect(() => {
    setSearch(searchParams.get("q") ?? "");
  }, [searchParams]);

  function update(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("pagina");
    router.push(`${pathname}?${params.toString()}`);
  }

  const hasFilters = ["tipo", "cuenta", "categoria", "ambito", "q"].some((key) =>
    searchParams.get(key),
  );

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card/70 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} />
        <Select
          value={searchParams.get("tipo") ?? ""}
          onChange={(event) => update("tipo", event.target.value)}
          className="h-9 w-auto min-w-36"
          aria-label="Tipo de movimiento"
        >
          <option value="">Todos los tipos</option>
          <option value="income">Ingresos</option>
          <option value="expense">Gastos</option>
          <option value="transfer">Transferencias</option>
        </Select>
        <Select
          value={searchParams.get("cuenta") ?? ""}
          onChange={(event) => update("cuenta", event.target.value)}
          className="h-9 w-auto min-w-40"
          aria-label="Cuenta"
        >
          <option value="">Todas las cuentas</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>
        <Select
          value={searchParams.get("categoria") ?? ""}
          onChange={(event) => update("categoria", event.target.value)}
          className="h-9 w-auto min-w-40"
          aria-label="Categoría"
        >
          <option value="">Todas las categorías</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.kind === "income" ? "↑ " : "↓ "}
              {category.name}
            </option>
          ))}
        </Select>
        <Select
          value={searchParams.get("ambito") ?? ""}
          onChange={(event) => update("ambito", event.target.value)}
          className="h-9 w-auto min-w-32"
          aria-label="Ámbito"
        >
          <option value="">Todos</option>
          <option value="personal">Personal</option>
          <option value="family">Familia</option>
        </Select>
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(pathname)}
            className="text-muted-foreground"
          >
            <X className="h-3.5 w-3.5" />
            Limpiar
          </Button>
        ) : null}
      </div>

      <form
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          update("q", search.trim());
        }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por descripción o nota… (Enter para buscar)"
          className="h-9 pl-9"
        />
      </form>
    </div>
  );
}
