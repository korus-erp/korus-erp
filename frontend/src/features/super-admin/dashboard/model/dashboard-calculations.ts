import type {
  AdministrativePending,
  DashboardCompany,
  DashboardData,
  DashboardMetrics,
  DashboardView,
  PeriodDays,
  RegistrationSummary,
} from "./dashboard.types";

const isWithinPeriod = (
  value: string,
  periodDays: PeriodDays,
  referenceDate: string,
) => {
  const periodStart = new Date(referenceDate);
  periodStart.setDate(periodStart.getDate() - periodDays);
  const date = new Date(value);

  return date >= periodStart && date <= new Date(referenceDate);
};

export const hasEffectiveCompanyAccess = (
  company: DashboardCompany,
  companies: DashboardCompany[],
) => {
  if (company.accessState === "blocked") {
    return false;
  }

  if (company.type !== "franchise" || !company.parentCompanyId) {
    return true;
  }

  const parent = companies.find((item) => item.id === company.parentCompanyId);
  return parent?.accessState !== "blocked";
};

export const calculateDashboardMetrics = (
  data: DashboardData,
): DashboardMetrics => {
  const operationalCompanies = data.companies.filter(
    (company) => company.type !== "principal",
  );

  const enabledCompanyIds = new Set(
    data.companies
      .filter((company) => hasEffectiveCompanyAccess(company, data.companies))
      .map((company) => company.id),
  );

  return {
    enabledCompanies: operationalCompanies.filter((company) =>
      enabledCompanyIds.has(company.id),
    ).length,
    blockedCompanies: operationalCompanies.filter(
      (company) => !enabledCompanyIds.has(company.id),
    ).length,
    delinquentContractors: data.companies.filter(
      (company) =>
        company.delinquent &&
        (company.type === "principal" || company.type === "independent"),
    ).length,
    enabledUsers: data.users.filter(
      (user) =>
        user.invitationState === "accepted" &&
        user.accessState === "enabled" &&
        user.companyIds.some((companyId) => enabledCompanyIds.has(companyId)),
    ).length,
  };
};

const calculateRegistrations = (
  data: DashboardData,
  periodDays: PeriodDays,
): RegistrationSummary =>
  data.companies.reduce<RegistrationSummary>(
    (summary, company) => {
      if (isWithinPeriod(company.registeredAt, periodDays, data.referenceDate)) {
        summary[company.type] += 1;
      }
      return summary;
    },
    { principal: 0, franchise: 0, independent: 0 },
  );

const buildPendingItems = (data: DashboardData): AdministrativePending[] => {
  const companiesById = new Map(
    data.companies.map((company) => [company.id, company]),
  );

  const financialItems: AdministrativePending[] = data.companies
    .filter(
      (company) =>
        company.delinquent &&
        (company.type === "principal" || company.type === "independent"),
    )
    .map((company) => ({
      id: `financial-${company.id}`,
      company: company.name,
      description: "Contratante com indicação de inadimplência",
      kind: "financial",
    }));

  const invitationItems: AdministrativePending[] = data.invitations
    .filter(
      (invitation) =>
        invitation.state === "pending" || invitation.state === "expired",
    )
    .map((invitation) => ({
      id: `invitation-${invitation.id}`,
      company:
        companiesById.get(invitation.companyId)?.name ?? "Não disponível",
      description:
        invitation.state === "expired"
          ? "Convite de administrador expirado"
          : "Convite de administrador pendente",
      kind:
        invitation.state === "expired"
          ? "invitation-expired"
          : "invitation-pending",
    }));

  return [...financialItems, ...invitationItems].slice(0, 5);
};

export const buildDashboardView = (
  data: DashboardData,
  registrationPeriod: PeriodDays,
  auditPeriod: PeriodDays,
): DashboardView => ({
  metrics: calculateDashboardMetrics(data),
  registrations: calculateRegistrations(data, registrationPeriod),
  invitations: {
    pending: data.invitations.filter((item) => item.state === "pending").length,
    expired: data.invitations.filter((item) => item.state === "expired").length,
  },
  pendingItems: buildPendingItems(data),
  recentActions: data.auditActions.filter((action) =>
    isWithinPeriod(action.occurredAt, auditPeriod, data.referenceDate),
  ),
});
