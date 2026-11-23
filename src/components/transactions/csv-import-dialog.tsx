"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import type { Account, Category } from "@/lib/types";
import { importTransactions, type ImportRowInput } from "@/lib/actions/transactions";
import { formatMoney, parseAmountToCents } from "@/lib/finance/money";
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
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Mapping = {
  date: string;
  description: string;
  amount: string;
  debit: string;
  credit: string;
};

type Parsed = {
  rows: ImportRowInput[];
  invalid: number;
};

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function detect(fields: string[], candidates: string[]): string {
  for (const candidate of candidates) {
    const match = fields.find((field) => normalize(field) === normalize(candidate));
    if (match) return match;
  }
  for (const candidate of candidates) {
    const match = fields.find((field) => normalize(field).includes(normalize(candidate)));
    if (match) return match;
  }
  return "";
}

function detectMapping(fields: string[]): Mapping {
  const date = detect(fields, ["fecha", "date", "fecha movimiento", "fecha transaccion"]);
  const description = detect(fields, [
    "descripcion",
    "description",
    "detalle",
    "concepto",
    "movimiento",
    "referencia",
  ]);
  const amount = detect(fields, ["monto", "valor", "amount", "importe", "total"]);
  const debit = detect(fields, ["debito", "cargo", "debit", "salida", "egreso", "retiro"]);
  const credit = detect(fields, ["credito", "abono", "credit", "entrada", "ingreso", "deposito"]);
  return {
    date,
    description,
    amount: amount && amount !== debit && amount !== credit ? amount : "",
    debit,
    credit,
  };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Arma la fecha y comprueba que exista de verdad: un extracto con 2026-02-30 o
 * mes 13 no debe entrar como movimiento válido.
 */
function isoOrNull(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseFlexibleDate(value: string): string | null {
  const text = (value ?? "").trim();
  if (!text) return null;

  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (match) return isoOrNull(Number(match[1]), Number(match[2]), Number(match[3]));

  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(text);
  if (match) {
    let year = Number(match[3]);
    if (year < 100) year += 2000;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const iso = isoOrNull(year, month, day);
    if (iso) return iso;
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
  }
  return null;
}

export function CsvImportDialog({
  accounts,
  categories,
}: {
  accounts: Account[];
  categories: Category[];
}) {
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [fields, setFields] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Mapping>({
    date: "",
    description: "",
    amount: "",
    debit: "",
    credit: "",
  });
  const [accountId, setAccountId] = useState<number | "">(accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState<number | "">("");
  const [scope, setScope] = useState<"personal" | "family">("personal");
  const [mode, setMode] = useState<"auto" | "expense" | "income">("auto");
  const [encoding, setEncoding] = useState("UTF-8");
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function readFile(file: File, nextEncoding = encoding) {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const result = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: "greedy",
        transformHeader: (header) => header.trim(),
      });
      const detectedFields = (result.meta.fields ?? []).filter(Boolean);
      setFields(detectedFields);
      setRawRows(result.data);
      setMapping(detectMapping(detectedFields));
      toast.success(`${result.data.length} filas leídas`);
    };
    reader.readAsText(file, nextEncoding);
  }

  const parsed = useMemo<Parsed>(() => {
    if (!mapping.date || (!mapping.amount && !mapping.debit && !mapping.credit)) {
      return { rows: [], invalid: 0 };
    }

    const rows: ImportRowInput[] = [];
    let invalid = 0;

    for (const raw of rawRows) {
      const date = parseFlexibleDate(raw[mapping.date] ?? "");
      if (!date) {
        invalid += 1;
        continue;
      }
      const description = mapping.description ? (raw[mapping.description] ?? "").trim() : "";

      let type: "income" | "expense" | null = null;
      let amount = 0;

      if (mapping.debit || mapping.credit) {
        const debit = Math.abs(parseAmountToCents(raw[mapping.debit] ?? "") ?? 0);
        const credit = Math.abs(parseAmountToCents(raw[mapping.credit] ?? "") ?? 0);
        if (debit > 0) {
          type = "expense";
          amount = debit;
        } else if (credit > 0) {
          type = "income";
          amount = credit;
        }
      } else {
        const value = parseAmountToCents(raw[mapping.amount] ?? "");
        if (value !== null && value !== 0) {
          amount = Math.abs(value);
          type = mode === "auto" ? (value < 0 ? "expense" : "income") : mode;
        }
      }

      if (!type || amount <= 0) {
        invalid += 1;
        continue;
      }

      rows.push({
        date,
        description: description.slice(0, 200),
        amount,
        type,
      });
    }

    return { rows, invalid };
  }, [rawRows, mapping, mode]);

  function submit() {
    if (!accountId) {
      toast.error("Selecciona la cuenta destino");
      return;
    }
    if (!parsed.rows.length) {
      toast.error("No hay filas válidas para importar");
      return;
    }

    startTransition(async () => {
      const result = await importTransactions({
        accountId: Number(accountId),
        categoryId: categoryId ? Number(categoryId) : null,
        scope,
        rows: parsed.rows,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        `${result.data?.inserted ?? 0} movimientos importados · ${result.data?.skipped ?? 0} duplicados omitidos`,
      );
      setOpen(false);
      router.refresh();
    });
  }

  function downloadTemplate() {
    const csv =
      "fecha,descripcion,monto\n2026-11-01,Mercado de la semana,-250000\n2026-11-05,Salario,6500000\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "plantilla-finanzas.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Upload className="h-3.5 w-3.5" />
          Importar CSV
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Importar extracto CSV</DialogTitle>
          <DialogDescription>
            Sube el archivo del banco, mapea las columnas y revisa la vista previa antes de
            importar. Los duplicados se omiten automáticamente.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Cuenta destino">
            <Select value={accountId} onChange={(event) => setAccountId(Number(event.target.value))}>
              <option value="">Selecciona…</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Categoría por defecto">
            <Select
              value={categoryId}
              onChange={(event) => setCategoryId(Number(event.target.value))}
            >
              <option value="">Sin categoría</option>
              {categories
                .filter((category) => category.kind === "expense")
                .map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Ámbito">
            <Select
              value={scope}
              onChange={(event) => setScope(event.target.value as "personal" | "family")}
            >
              <option value="personal">Personal</option>
              <option value="family">Familia</option>
            </Select>
          </Field>
        </div>

        <div className="mt-4 rounded-xl border border-dashed border-border-strong bg-background/40 p-4">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) readFile(file);
            }}
          />
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-muted text-muted-foreground">
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-medium">
                  {fileName || "Selecciona un archivo .csv"}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {rawRows.length
                    ? `${rawRows.length} filas · ${fields.length} columnas`
                    : "Delimitador y encabezados se detectan solos"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Select
                value={encoding}
                onChange={(event) => {
                  setEncoding(event.target.value);
                  const file = inputRef.current?.files?.[0];
                  if (file) readFile(file, event.target.value);
                }}
                className="h-8 w-auto text-[11px]"
                aria-label="Codificación"
              >
                <option value="UTF-8">UTF-8</option>
                <option value="ISO-8859-1">Latin-1</option>
              </Select>
              <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
                Elegir archivo
              </Button>
              <Button variant="ghost" size="sm" onClick={downloadTemplate}>
                <Download className="h-3.5 w-3.5" />
                Plantilla
              </Button>
            </div>
          </div>
        </div>

        {fields.length > 0 ? (
          <>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Columna de fecha *">
                <Select
                  value={mapping.date}
                  onChange={(event) => setMapping({ ...mapping, date: event.target.value })}
                >
                  <option value="">Selecciona…</option>
                  {fields.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Descripción">
                <Select
                  value={mapping.description}
                  onChange={(event) =>
                    setMapping({ ...mapping, description: event.target.value })
                  }
                >
                  <option value="">Sin usar</option>
                  {fields.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Monto único">
                <Select
                  value={mapping.amount}
                  onChange={(event) =>
                    setMapping({ ...mapping, amount: event.target.value, debit: "", credit: "" })
                  }
                >
                  <option value="">Sin usar</option>
                  {fields.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Débito / cargo">
                <Select
                  value={mapping.debit}
                  onChange={(event) =>
                    setMapping({ ...mapping, debit: event.target.value, amount: "" })
                  }
                >
                  <option value="">Sin usar</option>
                  {fields.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Crédito / abono">
                <Select
                  value={mapping.credit}
                  onChange={(event) =>
                    setMapping({ ...mapping, credit: event.target.value, amount: "" })
                  }
                >
                  <option value="">Sin usar</option>
                  {fields.map((field) => (
                    <option key={field} value={field}>
                      {field}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Signo del monto">
                <Select
                  value={mode}
                  onChange={(event) => setMode(event.target.value as typeof mode)}
                  disabled={Boolean(mapping.debit || mapping.credit)}
                >
                  <option value="auto">Negativo = gasto</option>
                  <option value="expense">Todos son gastos</option>
                  <option value="income">Todos son ingresos</option>
                </Select>
              </Field>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground">
                Vista previa · {parsed.rows.length} válidas · {parsed.invalid} con problemas
              </p>
              <Badge tone={parsed.rows.length ? "positive" : "warning"}>
                {parsed.rows.length ? "Listo para importar" : "Revisa el mapeo"}
              </Badge>
            </div>

            <div className="mt-2 max-h-56 overflow-auto rounded-xl border border-border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Fecha</TableHead>
                    <TableHead>Descripción</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead className="text-right">Monto</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsed.rows.slice(0, 8).map((row, index) => (
                    <TableRow key={`${row.date}-${index}`}>
                      <TableCell className="text-[11px]">{row.date}</TableCell>
                      <TableCell className="max-w-56 truncate text-[11px]">
                        {row.description || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge tone={row.type === "income" ? "positive" : "negative"}>
                          {row.type === "income" ? "Ingreso" : "Gasto"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="tabular text-[11px]">{formatMoney(row.amount)}</span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ) : null}

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending || !parsed.rows.length}>
            {pending ? "Importando…" : `Importar ${parsed.rows.length} movimientos`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
