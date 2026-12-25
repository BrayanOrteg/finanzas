"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Bot,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Tags,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type {
  Account,
  AccountType,
  ActionResult,
  Category,
  CategoryKind,
  RecurringRule,
  Settings,
} from "@/lib/types";
import {
  deleteAccount,
  setAccountArchived,
} from "@/lib/actions/accounts";
import {
  deleteCategory,
  setCategoryArchived,
} from "@/lib/actions/categories";
import { clearData, loadDemo } from "@/lib/actions/data";
import { regenerateApiToken, updateSettings } from "@/lib/actions/settings";
import { centsToInput, formatMoney, formatPercent, parseAmountToCents } from "@/lib/finance/money";
import { todayISO } from "@/lib/finance/dates";
import { ruleStatus } from "@/lib/finance/calendar";
import {
  computeSalary,
  solidarityRatePct,
  TAX_RULES_2026,
} from "@/lib/finance/tax";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CategoryIcon } from "@/components/ui/category-icon";
import { AccountDialog } from "@/components/settings/account-dialog";
import { CategoryDialog } from "@/components/settings/category-dialog";
import { RecurringSection } from "@/components/transactions/recurring-section";
import { ADOPTION_NOTICE_KEY, parseIds } from "@/lib/salary-rules";

const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  cash: "Efectivo",
  bank: "Banco",
  savings: "Ahorros",
  investment: "Inversión",
  credit_card: "Tarjeta de crédito",
  loan: "Crédito",
};

export function SettingsView({
  settings,
  accounts,
  categories,
  recurring,
  dbPath,
  lanUrl,
}: {
  settings: Settings;
  accounts: Account[];
  categories: Category[];
  recurring: RecurringRule[];
  dbPath: string;
  lanUrl?: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState("perfil");
  const [categoryKind, setCategoryKind] = useState<CategoryKind>("expense");

  const [profileName, setProfileName] = useState(settings.profile_name ?? "");
  const [monthlyIncome, setMonthlyIncome] = useState(
    centsToInput(Number(settings.monthly_income || 0)),
  );
  const [dtiLimit, setDtiLimit] = useState(settings.dti_limit ?? "30");
  const [emergencyMonths, setEmergencyMonths] = useState(settings.emergency_months ?? "6");
  const [salaryDay, setSalaryDay] = useState(settings.salary_day ?? "30");
  const [salaryDay2, setSalaryDay2] = useState(settings.salary_day_2 ?? "");
  const [chatId, setChatId] = useState(settings.telegram_chat_id ?? "");
  const [showToken, setShowToken] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  const [salaryGross, setSalaryGross] = useState(
    centsToInput(Number(settings.salary_gross || 0)),
  );
  const [healthPct, setHealthPct] = useState(settings.salary_health_pct ?? "4");
  const [pensionPct, setPensionPct] = useState(settings.salary_pension_pct ?? "4");
  const [solidarityPct, setSolidarityPct] = useState(
    settings.salary_solidarity_pct ?? "auto",
  );
  const [otherDeductions, setOtherDeductions] = useState(
    centsToInput(Number(settings.salary_other_deductions || 0)),
  );
  const [auxiliaries, setAuxiliaries] = useState(
    centsToInput(Number(settings.salary_auxiliaries || 0)),
  );

  const smmlv = Number(settings.tax_smmlv || TAX_RULES_2026.smmlv);
  const salary = computeSalary({
    gross: Math.max(0, parseAmountToCents(salaryGross) ?? 0),
    auxiliaries: Math.max(0, parseAmountToCents(auxiliaries) ?? 0),
    healthPct: Number(healthPct) || 0,
    pensionPct: Number(pensionPct) || 0,
    solidarityPct: solidarityPct === "auto" ? "auto" : Number(solidarityPct) || 0,
    other: Math.max(0, parseAmountToCents(otherDeductions) ?? 0),
    smmlv,
  });
  const usesSalary = salary.gross > 0;
  const autoSolidarity = solidarityRatePct(salary.ibcSmmlv);

  const filteredCategories = categories.filter((category) => category.kind === categoryKind);
  const incomeCount = categories.filter((category) => category.kind === "income").length;
  const expenseCount = categories.filter((category) => category.kind === "expense").length;

  function run(action: () => Promise<ActionResult>, success: string, id?: string) {
    setBusy(id ?? null);
    startTransition(async () => {
      const result = await action();
      setBusy(null);
      if (result.ok) {
        toast.success(success);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function saveProfile() {
    startTransition(async () => {
      const result = await updateSettings({
        profile_name: profileName.trim(),
        monthly_income: String(
          usesSalary ? salary.net : Math.max(0, parseAmountToCents(monthlyIncome) ?? 0),
        ),
        dti_limit: dtiLimit,
        emergency_months: emergencyMonths,
        salary_day: salaryDay,
        salary_day_2: salaryDay2,
        salary_gross: String(salary.gross),
        salary_health_pct: String(Number(healthPct) || 0),
        salary_pension_pct: String(Number(pensionPct) || 0),
        salary_solidarity_pct: solidarityPct,
        salary_other_deductions: String(
          Math.max(0, parseAmountToCents(otherDeductions) ?? 0),
        ),
        salary_auxiliaries: String(Math.max(0, parseAmountToCents(auxiliaries) ?? 0)),
      });
      if (result.ok) {
        toast.success("Perfil actualizado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function saveBot() {
    startTransition(async () => {
      const result = await updateSettings({ telegram_chat_id: chatId.trim() });
      if (result.ok) {
        toast.success("Chat de Telegram guardado");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function copy(text: string) {
    if (!text) return;
    navigator.clipboard.writeText(text);
    toast.success("Copiado al portapapeles");
  }

  /** Descarga con la cabecera Authorization: el token no queda en la URL ni en el historial. */
  async function download(path: string, fallbackName: string) {
    setDownloading(path);
    try {
      const response = await fetch(path, {
        headers: { Authorization: `Bearer ${settings.api_token ?? ""}` },
      });
      if (!response.ok) {
        toast.error("No se pudo descargar");
        return;
      }
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const name = /filename="([^"]*)"/.exec(disposition)?.[1] ?? fallbackName;
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Algunos navegadores empiezan la descarga después del click.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error("No se pudo descargar");
    } finally {
      setDownloading(null);
    }
  }

  function handleDemo() {
    if (
      accounts.length > 0 &&
      !window.confirm(
        "Esto BORRA todos tus datos actuales (movimientos, cuentas, deudas, presupuestos, familiares) y carga los datos de ejemplo. No se puede deshacer. ¿Continuar?",
      )
    ) {
      return;
    }
    startTransition(async () => {
      const result = await loadDemo();
      if (result.ok) {
        toast.success("Datos de ejemplo cargados");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  function handleClear() {
    if (
      !window.confirm(
        "Esto borrará TODOS tus movimientos, cuentas, deudas, presupuestos y familiares. Esta acción no se puede deshacer. ¿Continuar?",
      )
    ) {
      return;
    }
    startTransition(async () => {
      const result = await clearData();
      if (result.ok) {
        toast.success("Datos borrados");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="h-auto w-full flex-wrap justify-start gap-1 p-1.5">
        <TabsTrigger value="perfil">
          <User className="mr-1.5 h-3.5 w-3.5" />
          Perfil
        </TabsTrigger>
        <TabsTrigger value="cuentas">
          <Landmark className="mr-1.5 h-3.5 w-3.5" />
          Cuentas
        </TabsTrigger>
        <TabsTrigger value="categorias">
          <Tags className="mr-1.5 h-3.5 w-3.5" />
          Categorías
        </TabsTrigger>
        <TabsTrigger value="recurrentes">
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Recurrentes
        </TabsTrigger>
        <TabsTrigger value="datos">
          <Database className="mr-1.5 h-3.5 w-3.5" />
          Datos
        </TabsTrigger>
        <TabsTrigger value="bot">
          <Bot className="mr-1.5 h-3.5 w-3.5" />
          Bot / API
        </TabsTrigger>
      </TabsList>

      <TabsContent value="perfil">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Tu perfil financiero</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Estos valores alimentan la capacidad de endeudamiento y las proyecciones.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Field label="Nombre">
                <Input
                  value={profileName}
                  onChange={(event) => setProfileName(event.target.value)}
                  placeholder="¿Cómo te llamas?"
                  maxLength={60}
                />
              </Field>
              <Field
                label="Ingreso neto mensual"
                hint={
                  usesSalary
                    ? "Calculado desde tu sueldo bruto y los aportes de ley."
                    : "Lo que realmente recibes. También se usa cuando no hay suficientes movimientos."
                }
              >
                <Input
                  value={usesSalary ? centsToInput(salary.net) : monthlyIncome}
                  onChange={(event) => setMonthlyIncome(event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                  readOnly={usesSalary}
                  aria-readonly={usesSalary}
                  className={usesSalary ? "bg-muted/40 text-muted-foreground" : undefined}
                />
              </Field>
              {usesSalary ? (
                <p className="-mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  Se guardará <span className="font-medium text-foreground">{formatMoney(salary.net)}</span>{" "}
                  como tu ingreso neto. Si tu nómina descuenta algo más, súmalo en “Otros
                  descuentos”.
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Límite de endeudamiento">
                  <Select value={dtiLimit} onChange={(event) => setDtiLimit(event.target.value)}>
                    <option value="20">20% · conservador</option>
                    <option value="25">25% · prudente</option>
                    <option value="30">30% · bancos Colombia</option>
                    <option value="35">35% · flexible</option>
                    <option value="40">40% · máximo</option>
                  </Select>
                </Field>
                <Field label="Colchón de emergencia">
                  <Select
                    value={emergencyMonths}
                    onChange={(event) => setEmergencyMonths(event.target.value)}
                  >
                    {[3, 4, 5, 6, 9, 12].map((months) => (
                      <option key={months} value={months}>
                        {months} meses
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label="Día de pago del salario"
                  hint="Día del mes en que recibes tu nómina."
                >
                  <Input
                    type="number"
                    min={1}
                    max={31}
                    value={salaryDay}
                    onChange={(event) => setSalaryDay(event.target.value)}
                    placeholder="30"
                  />
                </Field>
                <Field
                  label="Segundo pago (opcional)"
                  hint="Si te pagan quincenal, el otro día."
                >
                  <Input
                    type="number"
                    min={1}
                    max={31}
                    value={salaryDay2}
                    onChange={(event) => setSalaryDay2(event.target.value)}
                    placeholder="—"
                  />
                </Field>
              </div>
              <Button onClick={saveProfile} disabled={pending} className="self-start">
                {pending ? (
                  "Guardando…"
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Guardar perfil
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Sueldo y descuentos de ley</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Calcula tu neto con salud, pensión y fondo de solidaridad. Puedes cambiar
                los porcentajes.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Field
                label="Sueldo bruto mensual"
                hint="El salario antes de salud, pensión y otros descuentos."
              >
                <Input
                  value={salaryGross}
                  onChange={(event) => setSalaryGross(event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
              <Field
                label="Auxilios mensuales"
                hint="Transporte, alimentación, voluntarios. No cotizan salud/pensión (Ley 100 art. 15); llegan enteros a tu neto y suman al bruto de renta."
              >
                <Input
                  value={auxiliaries}
                  onChange={(event) => setAuxiliaries(event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Salud %">
                  <Input
                    value={healthPct}
                    onChange={(event) => setHealthPct(event.target.value)}
                    inputMode="decimal"
                    placeholder="4"
                  />
                </Field>
                <Field label="Pensión %">
                  <Input
                    value={pensionPct}
                    onChange={(event) => setPensionPct(event.target.value)}
                    inputMode="decimal"
                    placeholder="4"
                  />
                </Field>
              </div>
              <Field
                label="Fondo de solidaridad"
                hint={`Automático según tu IBC: ${formatPercent(autoSolidarity, autoSolidarity % 1 === 0 ? 0 : 1)}. Aplica desde 4 SMMLV.`}
              >
                <Select
                  value={solidarityPct}
                  onChange={(event) => setSolidarityPct(event.target.value)}
                >
                  <option value="auto">Automático</option>
                  <option value="0">0%</option>
                  <option value="1">1%</option>
                  <option value="1.2">1,2%</option>
                  <option value="1.4">1,4%</option>
                  <option value="1.6">1,6%</option>
                  <option value="1.8">1,8%</option>
                  <option value="2">2%</option>
                </Select>
              </Field>
              <Field
                label="Otros descuentos mensuales"
                hint="Retención en la fuente, libranzas, préstamos, ahorro programado…"
              >
                <Input
                  value={otherDeductions}
                  onChange={(event) => setOtherDeductions(event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                />
              </Field>

              {usesSalary ? (
                <div className="rounded-xl border border-border bg-background/40 p-3 text-xs">
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-muted-foreground">Sueldo bruto</span>
                    <span className="font-medium">{formatMoney(salary.gross)}</span>
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-muted-foreground">
                      Salud ({formatPercent(salary.healthPct, 0)})
                    </span>
                    <span className="text-negative">− {formatMoney(salary.health)}</span>
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-muted-foreground">
                      Pensión ({formatPercent(salary.pensionPct, 0)})
                    </span>
                    <span className="text-negative">− {formatMoney(salary.pension)}</span>
                  </div>
                  {salary.solidarity > 0 ? (
                    <div className="flex items-center justify-between py-0.5">
                      <span className="text-muted-foreground">
                        Solidaridad ({formatPercent(salary.solidarityPct, 1)})
                      </span>
                      <span className="text-negative">− {formatMoney(salary.solidarity)}</span>
                    </div>
                  ) : null}
                  {salary.other > 0 ? (
                    <div className="flex items-center justify-between py-0.5">
                      <span className="text-muted-foreground">Otros descuentos</span>
                      <span className="text-negative">− {formatMoney(salary.other)}</span>
                    </div>
                  ) : null}
                  <div className="my-2 border-t border-border" />
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Neto mensual</span>
                    <span className="text-base font-semibold text-positive">
                      {formatMoney(salary.net)}
                    </span>
                  </div>
                  {salary.capped ? (
                    <p className="mt-2 text-[10px] leading-relaxed text-warning">
                      Los aportes se calculan sobre el tope de 25 SMMLV
                      ({formatMoney(smmlv * TAX_RULES_2026.maxContributionSmmlv)}).
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Escribe tu sueldo bruto para ver el descuento de aportes y tu neto.
                </p>
              )}

              <Link href="/impuestos" className="text-[11px] font-medium text-primary">
                Estimar mi renta y el tope de declaración →
              </Link>
            </CardContent>
          </Card>
        </div>

        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Resumen del sistema</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center justify-between rounded-xl border border-border bg-background/40 p-3">
              <span className="text-muted-foreground">Cuentas</span>
              <span className="font-medium">{accounts.length}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-background/40 p-3">
              <span className="text-muted-foreground">Categorías de ingreso</span>
              <span className="font-medium">{incomeCount}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-background/40 p-3">
              <span className="text-muted-foreground">Categorías de gasto</span>
              <span className="font-medium">{expenseCount}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-background/40 p-3">
              <span className="text-muted-foreground">Recurrentes activos</span>
              <span className="font-medium">
                {recurring.filter((rule) => ruleStatus(rule, todayISO()) === "active").length}
              </span>
            </div>
            <div className="rounded-xl border border-border bg-background/40 p-3 sm:col-span-2">
              <p className="text-muted-foreground">Base de datos local</p>
              <p className="mt-1 break-all font-mono text-[10px] text-foreground">{dbPath}</p>
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground sm:col-span-2">
              Todo se guarda en tu computador. No hay cuentas, nube ni telemetría.
            </p>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="cuentas">
        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>Cuentas y productos</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Efectivo, bancos, ahorros, inversiones, tarjetas y créditos.
              </p>
            </div>
            <AccountDialog
              trigger={
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  Nueva cuenta
                </Button>
              }
            />
          </CardHeader>
          <CardContent className="p-0">
            {accounts.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                Aún no tienes cuentas. Crea la primera para empezar.
              </div>
            ) : (
              <div className="divide-y divide-border/60">
                {accounts.map((account) => (
                  <div key={account.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: account.color ?? "#94a3b8" }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-xs font-medium">{account.name}</p>
                        <Badge tone="muted">{ACCOUNT_TYPE_LABEL[account.type]}</Badge>
                        {account.archived ? <Badge tone="warning">Archivada</Badge> : null}
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {account.type === "credit_card" && account.credit_limit
                          ? `Cupo ${formatMoney(account.credit_limit)} · `
                          : ""}
                        {account.type === "credit_card" && account.payment_day
                          ? `Pago día ${account.payment_day} · `
                          : ""}
                        Saldo inicial {formatMoney(account.initial_balance)}
                      </p>
                    </div>
                    <span
                      className={`tabular text-sm font-semibold ${
                        account.balance < 0 ? "text-negative" : "text-foreground"
                      }`}
                    >
                      {formatMoney(account.balance)}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <AccountDialog
                        initial={account}
                        trigger={
                          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Editar">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={account.archived ? "Reactivar" : "Archivar"}
                        disabled={pending && busy === `account-archive-${account.id}`}
                        onClick={() =>
                          run(
                            () => setAccountArchived(account.id, !account.archived),
                            account.archived ? "Cuenta reactivada" : "Cuenta archivada",
                            `account-archive-${account.id}`,
                          )
                        }
                      >
                        {account.archived ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <Archive className="h-3.5 w-3.5" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-negative"
                        aria-label="Eliminar"
                        disabled={pending && busy === `account-delete-${account.id}`}
                        onClick={() => {
                          if (
                            !window.confirm(
                              `¿Eliminar la cuenta "${account.name}"? Solo se puede si no tiene movimientos.`,
                            )
                          ) {
                            return;
                          }
                          run(
                            () => deleteAccount(account.id),
                            "Cuenta eliminada",
                            `account-delete-${account.id}`,
                          );
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="categorias">
        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>Categorías</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Agrupan movimientos, presupuestos y reportes.
              </p>
            </div>
            <div className="flex gap-2">
              <CategoryDialog
                defaultKind="expense"
                trigger={
                  <Button variant="outline" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    Gasto
                  </Button>
                }
              />
              <CategoryDialog
                defaultKind="income"
                trigger={
                  <Button variant="outline" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    Ingreso
                  </Button>
                }
              />
            </div>
          </CardHeader>
          <CardContent>
            <div className="mb-3 inline-flex gap-1 rounded-xl border border-border bg-background/50 p-1">
              {(["expense", "income"] as CategoryKind[]).map((kind) => (
                <button
                  key={kind}
                  onClick={() => setCategoryKind(kind)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    categoryKind === kind
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {kind === "expense" ? "Gastos" : "Ingresos"}
                </button>
              ))}
            </div>

            {filteredCategories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No hay categorías en este grupo.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {filteredCategories.map((category) => (
                  <div
                    key={category.id}
                    className="flex items-center gap-2.5 rounded-xl border border-border bg-background/40 p-2.5"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-background/60">
                      <CategoryIcon
                        name={category.icon}
                        color={category.color}
                        className="h-3.5 w-3.5"
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-medium">{category.name}</p>
                        {category.is_family ? (
                          <Badge tone="warning" className="gap-0.5 px-1.5 py-0">
                            <Users className="h-2.5 w-2.5" /> Familia
                          </Badge>
                        ) : null}
                        {category.archived ? <Badge tone="muted">Archivada</Badge> : null}
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        {category.kind === "income" ? "Ingreso" : "Gasto"}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <CategoryDialog
                        initial={category}
                        trigger={
                          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Editar">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={category.archived ? "Reactivar" : "Archivar"}
                        disabled={pending && busy === `category-archive-${category.id}`}
                        onClick={() =>
                          run(
                            () => setCategoryArchived(category.id, !category.archived),
                            category.archived ? "Categoría reactivada" : "Categoría archivada",
                            `category-archive-${category.id}`,
                          )
                        }
                      >
                        {category.archived ? (
                          <RotateCcw className="h-3.5 w-3.5" />
                        ) : (
                          <Archive className="h-3.5 w-3.5" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-negative"
                        aria-label="Eliminar"
                        disabled={pending && busy === `category-delete-${category.id}`}
                        onClick={() => {
                          if (
                            !window.confirm(
                              `¿Eliminar la categoría "${category.name}"? Solo se puede si no tiene movimientos ni presupuestos.`,
                            )
                          ) {
                            return;
                          }
                          run(
                            () => deleteCategory(category.id),
                            "Categoría eliminada",
                            `category-delete-${category.id}`,
                          );
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="recurrentes">
        <RecurringSection
          rules={recurring}
          accounts={accounts}
          categories={categories}
          pausedDuplicates={parseIds(settings[ADOPTION_NOTICE_KEY])}
        />
      </TabsContent>

      <TabsContent value="datos">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Download className="h-4 w-4 text-primary" />
                Exportar y respaldar
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Tus datos son tuyos. Descarga una copia cuando quieras.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Button
                variant="outline"
                className="w-full justify-start"
                disabled={downloading !== null}
                onClick={() => download("/api/export?format=json", "finanzas.json")}
              >
                <Download className="h-4 w-4" />
                Exportar todo (JSON)
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start"
                disabled={downloading !== null}
                onClick={() => download("/api/export?format=csv", "finanzas.csv")}
              >
                <Download className="h-4 w-4" />
                Exportar movimientos (CSV)
              </Button>
              <Button
                variant="outline"
                className="w-full justify-start"
                disabled={downloading !== null}
                onClick={() => download("/api/backup", "finanzas.db")}
              >
                <Database className="h-4 w-4" />
                Descargar base de datos SQLite
              </Button>
              <p className="mt-2 break-all rounded-lg border border-border bg-background/40 p-2 font-mono text-[10px] text-muted-foreground">
                {dbPath}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-4 w-4 text-warning" />
                Datos de ejemplo y limpieza
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Para probar la app o empezar de cero.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Button
                variant="outline"
                className="justify-start"
                onClick={handleDemo}
                disabled={pending}
              >
                <Plus className="h-4 w-4" />
                Cargar datos de ejemplo
              </Button>
              <Button
                variant="outline"
                className="justify-start text-negative hover:bg-negative/10"
                onClick={handleClear}
                disabled={pending}
              >
                <Trash2 className="h-4 w-4" />
                Borrar todos los datos
              </Button>
              <div className="mt-2 rounded-xl border border-warning/20 bg-warning/5 p-3 text-[10px] leading-relaxed text-warning">
                Borrar datos elimina movimientos, cuentas, deudas, presupuestos y familiares. Haz un
                backup antes si quieres conservarlos.
              </div>
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      <TabsContent value="bot">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-info" />
                Acceso por API y Telegram
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Para consultar y registrar desde el celular o un bot.
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Field
                label="Token de API"
                hint="Se envía como Authorization: Bearer <token>. No lo compartas."
              >
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={
                      settings.api_token
                        ? showToken
                          ? settings.api_token
                          : `${settings.api_token.slice(0, 6)}••••••••${settings.api_token.slice(-4)}`
                        : "Sin token"
                    }
                    className="font-mono text-[11px]"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => setShowToken((value) => !value)}
                    aria-label={showToken ? "Ocultar" : "Mostrar"}
                  >
                    {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => copy(settings.api_token ?? "")}
                    aria-label="Copiar"
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </Field>
              <Button
                variant="outline"
                className="self-start"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await regenerateApiToken();
                    if (result.ok && result.data) {
                      toast.success("Token regenerado");
                      router.refresh();
                    } else {
                      toast.error(result.ok ? "No se pudo generar" : result.error);
                    }
                  })
                }
              >
                <RefreshCw className="h-4 w-4" />
                Regenerar token
              </Button>

              <Field
                label="Chat ID de Telegram (obligatorio)"
                hint="Sin un chat autorizado el bot no registra nada ni responde comandos. Escríbele al bot y te devuelve tu chat ID por aquí."
              >
                <div className="flex gap-2">
                  <Input
                    value={chatId}
                    onChange={(event) => setChatId(event.target.value)}
                    placeholder="Ej. 123456789"
                  />
                  <Button variant="outline" onClick={saveBot} disabled={pending}>
                    Guardar
                  </Button>
                </div>
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cómo activar el bot</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-[11px] leading-relaxed text-muted-foreground">
              <ol className="flex list-decimal flex-col gap-2 pl-4">
                <li>
                  Crea un bot con <strong className="text-foreground">@BotFather</strong> en Telegram
                  y copia el token.
                </li>
                <li>
                  Crea un archivo <code className="rounded bg-muted px-1">.env.local</code> en la raíz
                  del proyecto con{" "}
                  <code className="rounded bg-muted px-1">
                    TELEGRAM_BOT_TOKEN=tu_token
                  </code>
                  .
                </li>
                <li>
                  Ejecuta <code className="rounded bg-muted px-1">pnpm bot</code> en otra terminal.
                </li>
                <li>Escribe /start al bot y prueba /gasto 25000 mercado.</li>
              </ol>

              <div className="rounded-xl border border-border bg-background/40 p-3">
                <p className="font-medium text-foreground">Comandos</p>
                <div className="mt-1.5 flex flex-col gap-1 font-mono text-[10px]">
                  <span>/gasto 25.000 mercado</span>
                  <span>/ingreso 6500000 salario</span>
                  <span>/saldo</span>
                  <span>/deudas</span>
                  <span>/ayuda</span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-background/40 p-3">
                <p className="font-medium text-foreground">API REST</p>
                <pre className="mt-1.5 overflow-x-auto text-[10px] leading-relaxed">
{`GET  /api/summary
POST /api/transactions
GET  /api/transactions?limit=20
Authorization: Bearer ${settings.api_token ? "…" : "<token>"}`}
                </pre>
              </div>

              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
                <p className="font-medium text-foreground">Desde el celular (misma WiFi)</p>
                {lanUrl ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                      {lanUrl}
                    </code>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-[10px]"
                      onClick={() => copy(lanUrl)}
                    >
                      <Copy className="h-3 w-3" />
                      Copiar
                    </Button>
                  </div>
                ) : (
                  <p className="mt-1 text-[11px]">
                    No se detectó una IP local. Revisa que la PC esté conectada a la red.
                  </p>
                )}
                <ol className="mt-2 flex list-decimal flex-col gap-1 pl-4 text-[11px]">
                  <li>Conecta el celular a la misma WiFi que esta PC.</li>
                  <li>Abre la dirección de arriba en el navegador del celular.</li>
                  <li>
                    En Chrome o Safari elige “Añadir a pantalla de inicio” para abrirla como app.
                  </li>
                </ol>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Si no carga, revisa el firewall de la PC y que los dos equipos estén en la misma
                  red. El servidor ya escucha en 0.0.0.0.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </TabsContent>
    </Tabs>
  );
}
