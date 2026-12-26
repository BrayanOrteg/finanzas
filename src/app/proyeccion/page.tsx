import { getProjectionData } from "@/lib/queries";
import { PageHeader } from "@/components/ui/page-header";
import { ProjectionView } from "@/components/projection/projection-view";

export default function ProjectionPage() {
  const data = getProjectionData();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Proyección"
        description='Tu saldo día a día con lo que ya sabe la app (sueldo, prima, recurrentes, cuotas, familia y plan de compras), escenarios "¿y si…?" y cuánto crédito te cabe.'
      />
      <ProjectionView data={data} />
    </div>
  );
}
