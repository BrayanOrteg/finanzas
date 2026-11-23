import path from "node:path";
import { headers } from "next/headers";
import {
  getAccounts,
  getCategories,
  getRecurringRules,
  getSettings,
} from "@/lib/queries";
import { getLanUrl } from "@/lib/lan";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsView } from "@/components/settings/settings-view";

export default async function SettingsPage() {
  const settings = getSettings();
  const accounts = getAccounts(true);
  const categories = getCategories(undefined, true);
  const recurring = getRecurringRules();
  const dbPath =
    process.env.FINANZAS_DB ?? path.join(process.cwd(), "data", "finanzas.db");
  // El puerto sale del host de la petición (sirve para 3000 o cualquier otro).
  const host = (await headers()).get("host") ?? "";
  const port = host.includes(":") ? host.split(":").pop() ?? "3000" : "3000";
  const lanUrl = getLanUrl(port);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Ajustes"
        description="Cuentas, categorías, datos y acceso desde otros dispositivos."
      />
      <SettingsView
        settings={settings}
        accounts={accounts}
        categories={categories}
        recurring={recurring}
        dbPath={dbPath}
        lanUrl={lanUrl}
      />
    </div>
  );
}
