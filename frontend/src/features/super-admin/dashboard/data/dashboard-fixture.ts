import type { DashboardIllustrativeData } from "../model/dashboard-data";

export const dashboardIllustrativeFixture = {
  illustrative: true,
  periodDays: 30,
  periodLabel: "Últimos 30 dias",
  metrics: [
    {
      id: "active-companies",
      label: "Empresas ativas",
      value: 42,
      description: "Empresas com acesso habilitado",
      tone: "success",
    },
    {
      id: "blocked-companies",
      label: "Empresas bloqueadas",
      value: 3,
      description: "Empresas com acesso bloqueado",
      tone: "danger",
    },
    {
      id: "enabled-users",
      label: "Usuários habilitados",
      value: 187,
      description: "Usuários com acesso habilitado",
      tone: "primary",
    },
    {
      id: "period-registrations",
      label: "Cadastros no período",
      value: 8,
      description: "Novas empresas nos últimos 30 dias",
      tone: "primary",
    },
    {
      id: "pending-invitations",
      label: "Convites pendentes",
      value: 5,
      description: "Convites aguardando aceite",
      tone: "warning",
    },
    {
      id: "expired-invitations",
      label: "Convites expirados",
      value: 2,
      description: "Convites fora do prazo de aceite",
      tone: "danger",
    },
  ],
  registrationsByWeek: [
    { label: "Semana 1", value: 1 },
    { label: "Semana 2", value: 2 },
    { label: "Semana 3", value: 3 },
    { label: "Semana 4", value: 2 },
  ],
  administrativeActions: [
    {
      id: "action-001",
      kind: "company-created",
      title: "Empresa cadastrada",
      description: "Aurora Mobile",
      occurredAt: "2026-10-07T09:10:00-03:00",
    },
    {
      id: "action-002",
      kind: "invitation-sent",
      title: "Convite enviado",
      description: "Aurora Mobile",
      occurredAt: "2026-10-06T16:20:00-03:00",
    },
    {
      id: "action-003",
      kind: "company-blocked",
      title: "Empresa bloqueada",
      description: "Conecta",
      occurredAt: "2026-10-05T14:32:00-03:00",
    },
  ],
  recentRegistrations: [
    {
      id: "company-001",
      companyName: "Aurora Mobile",
      branches: 5,
      status: "active",
      registeredAt: "2026-10-07",
    },
    {
      id: "company-002",
      companyName: "Conecta",
      branches: 3,
      status: "blocked",
      registeredAt: "2026-10-03",
    },
    {
      id: "company-003",
      companyName: "Nexo Celulares",
      branches: 2,
      status: "active",
      registeredAt: "2026-10-01",
    },
  ],
} satisfies DashboardIllustrativeData;
