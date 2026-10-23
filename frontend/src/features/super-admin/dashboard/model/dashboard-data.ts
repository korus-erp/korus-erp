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
    | "pending-invitations";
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

export function exigirIndicadores(data: DashboardCounts | null): DashboardCounts {
  if (data === null) {
    throw new Error("Não foi possível consultar os indicadores administrativos.");
  }
  return data;
}

export function isDashboardEmpty(data: DashboardCounts): boolean {
  return data.empresasCadastradas === 0
    && data.empresasAtivas === 0
    && data.empresasBloqueadas === 0
    && data.usuariosHabilitados === 0
    && data.filiaisAtivas === 0
    && data.convitesPendentes === 0;
}
