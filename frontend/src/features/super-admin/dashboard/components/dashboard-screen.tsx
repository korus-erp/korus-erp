import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";

export function DashboardScreen() {
  return (
    <div className="space-y-8">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
          Super Admin
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]">
          Dashboard
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Visão geral administrativa do Korus.
        </p>
      </header>

      <Card className="p-6 sm:p-10">
        <EmptyState
          title="Dados administrativos ainda não integrados"
          description="Os indicadores serão apresentados quando houver uma fonte de dados válida disponível."
        />
      </Card>
    </div>
  );
}
