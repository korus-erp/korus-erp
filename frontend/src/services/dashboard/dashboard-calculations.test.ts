import assert from "node:assert/strict";
import test from "node:test";
import type { DashboardData } from "@/domain/dashboard";
import {
  buildDashboardView,
  calculateDashboardMetrics,
} from "./dashboard-calculations.ts";

const scenario: DashboardData = {
  demonstration: true,
  referenceDate: "2026-09-16T15:00:00-03:00",
  companies: [
    {
      id: "principal",
      name: "Principal",
      type: "principal",
      accessState: "enabled",
      delinquent: true,
      registeredAt: "2026-09-13T10:00:00-03:00",
    },
    {
      id: "franchise-enabled",
      name: "Franquia liberada",
      type: "franchise",
      parentCompanyId: "principal",
      accessState: "enabled",
      delinquent: false,
      registeredAt: "2026-09-12T10:00:00-03:00",
    },
    {
      id: "franchise-blocked",
      name: "Franquia bloqueada",
      type: "franchise",
      parentCompanyId: "principal",
      accessState: "blocked",
      delinquent: false,
      registeredAt: "2026-08-25T10:00:00-03:00",
    },
    {
      id: "independent",
      name: "Independente",
      type: "independent",
      accessState: "enabled",
      delinquent: false,
      registeredAt: "2026-07-20T10:00:00-03:00",
    },
  ],
  users: [
    {
      id: "multi-company-user",
      displayName: "Usuário multivínculo",
      accessState: "enabled",
      invitationState: "accepted",
      companyIds: ["principal", "franchise-enabled", "franchise-blocked"],
    },
    {
      id: "franchise-user",
      displayName: "Usuário da franquia",
      accessState: "enabled",
      invitationState: "accepted",
      companyIds: ["franchise-enabled"],
    },
    {
      id: "blocked-user",
      displayName: "Usuário bloqueado",
      accessState: "blocked",
      invitationState: "accepted",
      companyIds: ["independent"],
    },
    {
      id: "pending-user",
      displayName: "Usuário pendente",
      accessState: "enabled",
      invitationState: "pending",
      companyIds: ["independent"],
    },
  ],
  invitations: [
    {
      id: "pending",
      recipientLabel: "Pendente",
      companyId: "independent",
      state: "pending",
      createdAt: "2026-09-15T10:00:00-03:00",
      expiresAt: "2026-09-22T10:00:00-03:00",
    },
    {
      id: "expired",
      recipientLabel: "Expirado",
      companyId: "franchise-blocked",
      state: "expired",
      createdAt: "2026-09-01T10:00:00-03:00",
      expiresAt: "2026-09-08T10:00:00-03:00",
    },
  ],
  auditActions: [
    {
      id: "recent",
      occurredAt: "2026-09-15T10:00:00-03:00",
      actor: "Admin",
      action: "Alterou",
      target: "Empresa",
    },
    {
      id: "older",
      occurredAt: "2026-08-25T10:00:00-03:00",
      actor: "Admin",
      action: "Cadastrou",
      target: "Franquia",
    },
  ],
};

test("calcula os indicadores atuais sem contar principais ou usuários em duplicidade", () => {
  assert.deepEqual(calculateDashboardMetrics(scenario), {
    enabledCompanies: 2,
    blockedCompanies: 1,
    delinquentContractors: 1,
    enabledUsers: 2,
  });
});

test("aplica o bloqueio herdado da principal sem alterar o bloqueio próprio", () => {
  const companies = scenario.companies.map((company) =>
    company.id === "principal"
      ? { ...company, accessState: "blocked" as const }
      : company,
  );

  assert.deepEqual(calculateDashboardMetrics({ ...scenario, companies }), {
    enabledCompanies: 1,
    blockedCompanies: 2,
    delinquentContractors: 1,
    enabledUsers: 0,
  });
});

test("filtra cadastros e auditoria pelo período selecionado", () => {
  const sevenDays = buildDashboardView(scenario, 7, 7);
  const thirtyDays = buildDashboardView(scenario, 30, 30);

  assert.deepEqual(sevenDays.registrations, {
    principal: 1,
    franchise: 1,
    independent: 0,
  });
  assert.equal(sevenDays.recentActions.length, 1);
  assert.deepEqual(thirtyDays.registrations, {
    principal: 1,
    franchise: 2,
    independent: 0,
  });
  assert.equal(thirtyDays.recentActions.length, 2);
});
