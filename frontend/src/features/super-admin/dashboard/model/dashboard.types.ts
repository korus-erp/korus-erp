export type CompanyType = "principal" | "franchise" | "independent";
export type AccessState = "enabled" | "blocked";
export type InvitationState = "accepted" | "pending" | "expired";
export type PeriodDays = 7 | 30 | 90;

export type DashboardCompany = {
  id: string;
  name: string;
  type: CompanyType;
  parentCompanyId?: string;
  accessState: AccessState;
  delinquent: boolean;
  registeredAt: string;
};

export type DashboardUser = {
  id: string;
  displayName: string;
  accessState: AccessState;
  invitationState: InvitationState;
  companyIds: string[];
};

export type DashboardInvitation = {
  id: string;
  recipientLabel: string;
  companyId: string;
  state: InvitationState;
  createdAt: string;
  expiresAt: string;
};

export type DashboardAuditAction = {
  id: string;
  occurredAt: string;
  actor: string;
  action: string;
  target: string;
};

export type DashboardData = {
  demonstration: true;
  referenceDate: string;
  companies: DashboardCompany[];
  users: DashboardUser[];
  invitations: DashboardInvitation[];
  auditActions: DashboardAuditAction[];
};

export type DashboardMetrics = {
  enabledCompanies: number;
  blockedCompanies: number;
  delinquentContractors: number;
  enabledUsers: number;
};

export type RegistrationSummary = {
  principal: number;
  franchise: number;
  independent: number;
};

export type InvitationSummary = {
  pending: number;
  expired: number;
};

export type AdministrativePending = {
  id: string;
  company: string;
  description: string;
  kind: "financial" | "invitation-pending" | "invitation-expired";
};

export type DashboardView = {
  metrics: DashboardMetrics;
  registrations: RegistrationSummary;
  invitations: InvitationSummary;
  pendingItems: AdministrativePending[];
  recentActions: DashboardAuditAction[];
};
