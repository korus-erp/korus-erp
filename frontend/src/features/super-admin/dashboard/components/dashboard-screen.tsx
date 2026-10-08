import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import type { DashboardIllustrativeData } from "../model/dashboard-data";
import { AdministrativeActions } from "./administrative-actions";
import { DashboardMetricCard } from "./dashboard-metric-card";
import { RecentRegistrationsTable } from "./recent-registrations-table";
import { RegistrationChart } from "./registration-chart";

export function DashboardScreen({ data }: { data: DashboardIllustrativeData }) {
  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              Super Admin
            </p>
            <Badge tone="info">Dados ilustrativos</Badge>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]">
            Dashboard administrativo
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Visão geral da plataforma.
          </p>
        </div>
        <div>
          <Button
            aria-describedby="dashboard-period-description"
            className="w-full sm:w-auto"
            disabled
            title="Período informativo para os dados ilustrativos"
            variant="secondary"
          >
            <Icon name="calendar" className="h-4 w-4" />
            {data.periodLabel}
          </Button>
          <span className="sr-only" id="dashboard-period-description">
            O período é somente informativo e não filtra dados reais.
          </span>
        </div>
      </header>

      <section aria-label="Indicadores administrativos ilustrativos">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {data.metrics.map((metric) => (
            <DashboardMetricCard key={metric.id} metric={metric} />
          ))}
        </div>
      </section>

      <section className="grid min-w-0 items-stretch gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
        <RegistrationChart weeks={data.registrationsByWeek} />
        <AdministrativeActions actions={data.administrativeActions} />
      </section>

      <section>
        <RecentRegistrationsTable registrations={data.recentRegistrations} />
      </section>
    </div>
  );
}
