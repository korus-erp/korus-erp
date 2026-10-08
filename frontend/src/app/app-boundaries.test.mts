import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readAppFile = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

test("mantém o RootLayout neutro e põe o shell atrás do limite administrativo", async () => {
  const [rootLayout, superAdminLayout, adminLayout, adminTemplate, appLayout, appTemplate, dashboardPage] = await Promise.all([
    readAppFile("./layout.tsx"),
    readAppFile("./(super-admin)/layout.tsx"),
    readAppFile("./(super-admin)/admin/layout.tsx"),
    readAppFile("./(super-admin)/admin/template.tsx"),
    readAppFile("./app/layout.tsx"),
    readAppFile("./app/template.tsx"),
    readAppFile("./(super-admin)/admin/dashboard/page.tsx"),
  ]);

  assert.doesNotMatch(rootLayout, /SuperAdminShell|features\/super-admin/);
  assert.doesNotMatch(superAdminLayout, /SuperAdminShell/);
  assert.match(adminLayout, /RouteAccess/);
  assert.match(adminTemplate, /RouteAccess.*shell=\{SuperAdminShell\}/);
  assert.match(appLayout, /RouteAccess/);
  assert.match(appTemplate, /RouteAccess/);
  assert.match(dashboardPage, /DashboardScreen/);
});

test("isola o preview visual das rotas oficiais protegidas", async () => {
  const [previewPage, adminLayout, appLayout] = await Promise.all([
    readAppFile("./dev/super-admin-shell/page.tsx"),
    readAppFile("./(super-admin)/admin/layout.tsx"),
    readAppFile("./app/layout.tsx"),
  ]);

  assert.match(previewPage, /assertDevelopmentPreview\(process\.env\.NODE_ENV, notFound\)/);
  assert.match(previewPage, /SuperAdminShell/);
  assert.match(
    previewPage,
    /SuperAdminShell activeNavigationHref="\/admin\/dashboard"/,
  );
  assert.doesNotMatch(
    previewPage,
    /RouteAccess|getServerSession|consultSession|cookies\(|korus_session|usuarioId|empresaId|filialId|NEXT_PUBLIC_/,
  );
  assert.match(adminLayout, /RouteAccess ambiente="super-admin"/);
  assert.match(appLayout, /RouteAccess ambiente="empresa"/);
});
