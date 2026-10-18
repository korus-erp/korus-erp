import { EmptyState } from "@/components/ui/states";
import {
  dashboardMetrics,
  isDashboardEmpty,
  type DashboardCounts,
} from "../model/dashboard-data";
import { DashboardMetricCard } from "./dashboard-metric-card";

export function DashboardScreen({ data }: { data: DashboardCounts }) {
  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Super Admin</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]">
            Dashboard administrativo
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Visão geral da plataforma.
          </p>
        </div>
      </header>
      {isDashboardEmpty(data) ? (
        <EmptyState
          title="Nenhum registro administrativo encontrado"
          description="Os indicadores estão disponíveis, mas ainda não há registros contabilizados."
        />
      ) : (
        <section aria-labelledby="dashboard-indicadores">
          <h2 className="sr-only" id="dashboard-indicadores">Indicadores administrativos</h2>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            {dashboardMetrics(data).map((metric) => (
              <DashboardMetricCard key={metric.id} metric={metric} />
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
