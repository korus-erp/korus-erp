import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readComponent = (name: string) =>
  readFile(new URL(`./${name}`, import.meta.url), "utf8");

test("compõe as seções do dashboard sem duplicar o application shell", async () => {
  const [source, metricCard] = await Promise.all([
    readComponent("dashboard-screen.tsx"),
    readComponent("dashboard-metric-card.tsx"),
  ]);

  assert.match(source, /Dashboard administrativo/);
  assert.match(source, /Dados ilustrativos/);
  assert.match(source, /<DashboardMetricCard/);
  assert.match(source, /<RegistrationChart/);
  assert.match(source, /<AdministrativeActions/);
  assert.match(source, /<RecentRegistrationsTable/);
  assert.match(source, /2xl:grid-cols-6/);
  assert.doesNotMatch(metricCard, /border-t/);
  assert.doesNotMatch(source, /SuperAdminShell|Sidebar|Header/);
});

test("mantém período e ações sem comportamento fictício", async () => {
  const [screen, table] = await Promise.all([
    readComponent("dashboard-screen.tsx"),
    readComponent("recent-registrations-table.tsx"),
  ]);

  assert.match(screen, /disabled/);
  assert.match(screen, /somente informativo e não filtra dados reais/);
  assert.match(table, /<Table/);
  assert.match(table, /<Badge/);
  assert.match(table, /<Button[\s\S]*?disabled/);
  assert.doesNotMatch(table, /<Link|href=/);
});
