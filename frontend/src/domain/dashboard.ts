export type CompanyType = "principal" | "franchise" | "independent";
export type AccessState = "enabled" | "blocked";
export type InvitationState = "accepted" | "pending" | "expired";
export type PeriodDays = 7 | 30 | 90;

export type Company = {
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

export type Invitation = {
  id: string;
  recipientLabel: string;
  companyId: string;
  state: InvitationState;
  createdAt: string;
  expiresAt: string;
};

export type AuditAction = {
  id: string;
  occurredAt: string;
  actor: string;
  action: string;
  target: string;
};

export type DashboardData = {
  demonstration: true;
  referenceDate: string;
  companies: Company[];
  users: DashboardUser[];
  invitations: Invitation[];
  auditActions: AuditAction[];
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
  recentActions: AuditAction[];
};
