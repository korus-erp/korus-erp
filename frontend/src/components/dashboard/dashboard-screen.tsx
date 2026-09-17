"use client";

import { useEffect, useMemo, useState } from "react";
import type { DashboardData, PeriodDays } from "@/domain/dashboard";
import { dashboardDataSource } from "@/services/dashboard";
import { buildDashboardView } from "@/services/dashboard/dashboard-calculations";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Icon } from "@/components/ui/icons";
import { MetricCard } from "./metric-card";
import {
  AdministrativePendingList,
  CompanyRegistrationSummary,
  InvitationSummaryCard,
  QuickActions,
  RecentAuditList,
  SectionHeader,
} from "./dashboard-sections";

const periodOptions: Array<{ value: PeriodDays; label: string }> = [
  { value: 7, label: "Últimos 7 dias" },
  { value: 30, label: "Últimos 30 dias" },
  { value: 90, label: "Últimos 90 dias" },
];

function PeriodSelect({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: PeriodDays;
  onChange: (value: PeriodDays) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-muted" htmlFor={id}>
      <Icon name="calendar" className="h-4 w-4" />
      <span className="sr-only">{label}</span>
      <select
        className="select-control"
        id={id}
        onChange={(event) => onChange(Number(event.target.value) as PeriodDays)}
        value={value}
      >
        {periodOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DashboardScreen() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState(false);
  const [requestVersion, setRequestVersion] = useState(0);
  const [registrationPeriod, setRegistrationPeriod] = useState<PeriodDays>(30);
  const [auditPeriod, setAuditPeriod] = useState<PeriodDays>(30);

  useEffect(() => {
    let active = true;

    dashboardDataSource
      .getDashboardData()
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [requestVersion]);

  const view = useMemo(
    () =>
      data
        ? buildDashboardView(data, registrationPeriod, auditPeriod)
        : null,
    [data, registrationPeriod, auditPeriod],
  );

  if (error) {
    return (
      <ErrorState
        onRetry={() => {
          setError(false);
          setData(null);
          setRequestVersion((value) => value + 1);
        }}
      />
    );
  }

  if (!data || !view) {
    return <LoadingState />;
  }

  if (
    data.companies.length === 0 &&
    data.users.length === 0 &&
    data.invitations.length === 0 &&
    data.auditActions.length === 0
  ) {
    return (
      <Card className="p-5 sm:p-8">
        <EmptyState
          title="Base de demonstração vazia"
          description="Não há dados disponíveis para compor o Dashboard do Super Admin."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <nav aria-label="Navegação estrutural" className="mb-2 flex items-center gap-1 text-xs text-muted">
            <span>Super Admin</span>
            <Icon name="chevron" className="h-3 w-3" />
            <span aria-current="page" className="text-ink">Dashboard</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Visão geral</h1>
            <Badge tone="info">Demonstração</Badge>
          </div>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Acompanhe o acesso das empresas, usuários e pendências administrativas da plataforma.
          </p>
        </div>
        <p className="rounded-control border border-line bg-surface px-3 py-2 text-xs text-muted">
          <strong className="text-ink">Situação atual:</strong> acesso e inadimplência não seguem o filtro de período.
        </p>
      </div>

      <div aria-label="Indicadores da situação atual" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Empresas ativas" value={view.metrics.enabledCompanies} description="Franquias e independentes com acesso efetivamente liberado" icon="building" tone="success" />
        <MetricCard label="Empresas bloqueadas" value={view.metrics.blockedCompanies} description="Bloqueios próprios ou herdados, sem duplicidade" icon="lock" tone="danger" />
        <MetricCard label="Contratantes inadimplentes" value={view.metrics.delinquentContractors} description="Principais e independentes; não altera o acesso automaticamente" icon="wallet" tone="warning" />
        <MetricCard label="Usuários habilitados" value={view.metrics.enabledUsers} description="Usuários únicos com convite aceito e acesso efetivo" icon="users" tone="primary" />
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <SectionHeader title="Cadastros no período" description="Empresas registradas na janela selecionada">
            <PeriodSelect id="registration-period" label="Período dos cadastros" value={registrationPeriod} onChange={setRegistrationPeriod} />
          </SectionHeader>
          <CompanyRegistrationSummary summary={view.registrations} />
        </Card>
        <Card className="xl:col-span-2">
          <SectionHeader title="Convites" description="Situação atual dos convites administrativos" />
          <InvitationSummaryCard summary={view.invitations} />
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <AdministrativePendingList items={view.pendingItems} />
        </div>
        <div className="xl:col-span-2">
          <QuickActions />
        </div>
      </div>

      <Card>
        <SectionHeader title="Últimas ações administrativas" description="Histórico recente com dados de demonstração">
          <PeriodSelect id="audit-period" label="Período das ações administrativas" value={auditPeriod} onChange={setAuditPeriod} />
        </SectionHeader>
        <RecentAuditList actions={view.recentActions} />
      </Card>
    </div>
  );
}
