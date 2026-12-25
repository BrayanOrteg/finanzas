import {
  getAnnualTotals,
  getGrossAssets,
  getMonthlyAverages,
  getPrimaReceipts,
  getSettings,
} from "@/lib/queries";
import { PageHeader } from "@/components/ui/page-header";
import { TaxView } from "@/components/tax/tax-view";

export default function TaxPage() {
  const settings = getSettings();
  const annual = getAnnualTotals(12);
  const accountAssets = getGrossAssets();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Impuestos y renta"
        description="Cuánto pagarías de renta y en cuánto tiempo llegarías al tope para declarar."
      />
      <TaxView
        settings={settings}
        accountAssets={accountAssets}
        annualExpenses={annual.expenses}
        averageIncome={getMonthlyAverages(3).income}
        primaReceipts={getPrimaReceipts()}
      />
    </div>
  );
}
