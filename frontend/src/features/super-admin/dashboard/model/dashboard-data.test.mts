import assert from "node:assert/strict";
import test from "node:test";
import { dashboardIllustrativeFixture } from "../data/dashboard-fixture.ts";
import {
  formatBranchCount,
  formatDatePtBr,
  formatDateTimePtBr,
  getRegistrationChartMaximum,
  getRegistrationStatusPresentation,
} from "./dashboard-data.ts";

test("mantém os seis indicadores explicitamente ilustrativos", () => {
  assert.equal(dashboardIllustrativeFixture.illustrative, true);
  assert.equal(dashboardIllustrativeFixture.periodDays, 30);
  assert.deepEqual(
    dashboardIllustrativeFixture.metrics.map(({ label, value }) => ({
      label,
      value,
    })),
    [
      { label: "Empresas ativas", value: 42 },
      { label: "Empresas bloqueadas", value: 3 },
      { label: "Usuários habilitados", value: 187 },
      { label: "Cadastros no período", value: 8 },
      { label: "Convites pendentes", value: 5 },
      { label: "Convites expirados", value: 2 },
    ],
  );
});

test("distribui os cadastros do período entre as quatro semanas", () => {
  assert.equal(dashboardIllustrativeFixture.registrationsByWeek.length, 4);
  assert.equal(
    dashboardIllustrativeFixture.registrationsByWeek.reduce(
      (total, week) => total + week.value,
      0,
    ),
    8,
  );
  assert.equal(
    getRegistrationChartMaximum(
      dashboardIllustrativeFixture.registrationsByWeek,
    ),
    3,
  );
});

test("representa apenas os três tipos de ação solicitados", () => {
  assert.deepEqual(
    dashboardIllustrativeFixture.administrativeActions.map(({ kind }) => kind),
    ["company-created", "invitation-sent", "company-blocked"],
  );
  assert.deepEqual(
    dashboardIllustrativeFixture.administrativeActions.map(
      ({ description, occurredAt }) => ({ description, occurredAt }),
    ),
    [
      {
        description: "Aurora Mobile",
        occurredAt: "2026-10-07T09:10:00-03:00",
      },
      {
        description: "Aurora Mobile",
        occurredAt: "2026-10-06T16:20:00-03:00",
      },
      {
        description: "Conecta",
        occurredAt: "2026-10-05T14:32:00-03:00",
      },
    ],
  );
});

test("formata datas, filiais e estados para português brasileiro", () => {
  assert.equal(formatDatePtBr("2026-10-07"), "07/10/2026");
  assert.equal(formatDatePtBr("valor-inválido"), "Data indisponível");
  assert.equal(
    formatDateTimePtBr("2026-10-07T09:10:00-03:00"),
    "07/10/2026 às 09:10",
  );
  assert.equal(
    formatDateTimePtBr("valor-inválido"),
    "Data e hora indisponíveis",
  );
  assert.equal(formatBranchCount(1), "1 filial");
  assert.equal(formatBranchCount(3), "3 filiais");
  assert.deepEqual(getRegistrationStatusPresentation("active"), {
    label: "Ativa",
    tone: "success",
  });
  assert.deepEqual(getRegistrationStatusPresentation("blocked"), {
    label: "Bloqueada",
    tone: "danger",
  });
});

test("mantém os cadastros recentes definidos no Figma", () => {
  assert.deepEqual(dashboardIllustrativeFixture.recentRegistrations, [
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
  ]);
});
