export type DashboardMetricTone =
  | "primary"
  | "success"
  | "warning"
  | "danger";

export type DashboardMetric = {
  readonly id:
    | "registered-companies"
    | "active-companies"
    | "blocked-companies"
    | "enabled-users"
    | "active-branches"
    | "period-registrations"
    | "pending-invitations"
    | "expired-invitations";
  readonly label: string;
  readonly value: number | null;
  readonly description: string;
  readonly tone: DashboardMetricTone;
};

export type DashboardCounts = {
  readonly empresasCadastradas: number;
  readonly empresasAtivas: number;
  readonly empresasBloqueadas: number;
  readonly usuariosHabilitados: number;
  readonly filiaisAtivas: number;
  readonly convitesPendentes: number | null;
};

export function dashboardMetrics(data: DashboardCounts): readonly DashboardMetric[] {
  return [
    { id: "registered-companies", label: "Empresas cadastradas", value: data.empresasCadastradas, description: "Total de empresas", tone: "primary" },
    { id: "active-companies", label: "Empresas ativas", value: data.empresasAtivas, description: "Empresas com acesso ativo", tone: "success" },
    { id: "blocked-companies", label: "Empresas bloqueadas", value: data.empresasBloqueadas, description: "Empresas com acesso bloqueado", tone: "danger" },
    { id: "enabled-users", label: "Usuários habilitados", value: data.usuariosHabilitados, description: "Usuários com habilitação ativa", tone: "primary" },
    { id: "active-branches", label: "Filiais ativas", value: data.filiaisAtivas, description: "Contagem agregada de filiais", tone: "primary" },
    { id: "pending-invitations", label: "Convites pendentes", value: data.convitesPendentes, description: "Convites aguardando conclusão", tone: "warning" },
  ];
}

export type RegistrationWeek = {
  readonly label: string;
  readonly value: number;
};

export type AdministrativeActionKind =
  | "company-created"
  | "invitation-sent"
  | "company-blocked";

export type AdministrativeAction = {
  readonly id: string;
  readonly kind: AdministrativeActionKind;
  readonly title: string;
  readonly description: string;
  readonly occurredAt: string;
};

export type RecentRegistrationStatus = "active" | "blocked";

export type RecentRegistration = {
  readonly id: string;
  readonly companyName: string;
  readonly branches: number;
  readonly status: RecentRegistrationStatus;
  readonly registeredAt: string;
};

export type DashboardIllustrativeData = {
  readonly illustrative: true;
  readonly periodDays: 30;
  readonly periodLabel: "Últimos 30 dias";
  readonly metrics: readonly DashboardMetric[];
  readonly registrationsByWeek: readonly RegistrationWeek[];
  readonly administrativeActions: readonly AdministrativeAction[];
  readonly recentRegistrations: readonly RecentRegistration[];
};

export function formatDatePtBr(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);

  if (!match) {
    return "Data indisponível";
  }

  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

export function formatDateTimePtBr(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(date);

  if (!match) {
    return "Data e hora indisponíveis";
  }

  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} às ${hour}:${minute}`;
}

export function formatBranchCount(branches: number): string {
  return `${branches} ${branches === 1 ? "filial" : "filiais"}`;
}

export function getRegistrationChartMaximum(
  weeks: readonly RegistrationWeek[],
): number {
  return Math.max(1, ...weeks.map(({ value }) => value));
}

export function getRegistrationStatusPresentation(
  status: RecentRegistrationStatus,
) {
  return status === "active"
    ? { label: "Ativa", tone: "success" as const }
    : { label: "Bloqueada", tone: "danger" as const };
}
