import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const componentFiles = [
  "./dashboard-screen.tsx",
  "./dashboard-metric-card.tsx",
  "../../../../app/(super-admin)/admin/dashboard/loading.tsx",
  "../../../../app/(super-admin)/admin/dashboard/error.tsx",
  "../../../../app/(super-admin)/admin/dashboard/page.tsx",
] as const;

test("trata carregamento, erro e vazio com os estados oficiais", async () => {
  const [screen, card, loading, error, page] = await Promise.all(
    componentFiles.map((file) => readFile(new URL(file, import.meta.url), "utf8")),
  );

  assert.match(loading, /LoadingState/);
  assert.doesNotMatch(loading, /<p role="status"/);

  assert.match(error, /"use client"/);
  assert.match(error, /ErrorState/);
  assert.match(error, /retry/);

  assert.match(screen, /EmptyState/);
  assert.match(screen, /isDashboardEmpty/);
  assert.match(screen, /<dl/);
  assert.doesNotMatch(screen, /Indicadores indisponíveis/);
  assert.doesNotMatch(screen, /role="alert"/);
  assert.match(screen, /data: DashboardCounts/);
  assert.doesNotMatch(screen, /DashboardCounts \| null/);
  assert.doesNotMatch(screen, /border-line/);
  assert.doesNotMatch(screen, /border-border/);

  assert.match(page, /exigirIndicadores/);

  assert.match(card, /<dt/);
  assert.match(card, /<dd/);
  assert.match(card, /metric\.description/);
});

test("não mantém resíduo do dashboard ilustrativo", async () => {
  const [screen, card, data] = await Promise.all([
    readFile(new URL("./dashboard-screen.tsx", import.meta.url), "utf8"),
    readFile(new URL("./dashboard-metric-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../model/dashboard-data.ts", import.meta.url), "utf8"),
  ]);

  for (const source of [screen, card, data]) {
    assert.doesNotMatch(
      source,
      /DashboardIllustrativeData|RegistrationWeek|AdministrativeAction|RecentRegistration|period-registrations|expired-invitations|dashboardIllustrativeFixture/,
    );
  }
});
