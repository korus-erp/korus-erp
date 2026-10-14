import { dashboardMetrics, type DashboardCounts } from "../model/dashboard-data";
import { DashboardMetricCard } from "./dashboard-metric-card";

export function DashboardScreen({ data }: { data: DashboardCounts | null }) {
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
      {data ? (
        <section aria-label="Indicadores administrativos">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            {dashboardMetrics(data).map((metric) => (
              <DashboardMetricCard key={metric.id} metric={metric} />
            ))}
          </div>
        </section>
      ) : (
        <section role="alert" className="rounded-control border border-border p-5">
          <h2 className="font-semibold text-ink">Indicadores indisponíveis</h2>
          <p className="mt-2 text-sm text-muted">Não foi possível carregar os dados administrativos. Tente novamente em instantes.</p>
        </section>
      )}
    </div>
  );
}
