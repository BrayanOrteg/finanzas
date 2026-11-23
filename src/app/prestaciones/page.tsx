import { getBenefits } from "@/lib/queries";
import { PageHeader } from "@/components/ui/page-header";
import { BenefitsView } from "@/components/benefits/benefits-view";

export default function BenefitsPage() {
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Prestaciones"
        description="Prima de servicios y cesantías: lo que te toca por ley, aparte de tu plata disponible."
      />
      <BenefitsView benefits={getBenefits()} />
    </div>
  );
}
