import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readAppFile = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

test("mantém os shells atrás dos limites autenticados de cada ambiente", async () => {
  const [
    rootLayout,
    superAdminLayout,
    adminLayout,
    adminTemplate,
    appLayout,
    appTemplate,
    adminDashboardPage,
    empresaDashboardPage,
  ] = await Promise.all([
    readAppFile("./layout.tsx"),
    readAppFile("./(super-admin)/layout.tsx"),
    readAppFile("./(super-admin)/admin/layout.tsx"),
    readAppFile("./(super-admin)/admin/template.tsx"),
    readAppFile("./app/layout.tsx"),
    readAppFile("./app/template.tsx"),
    readAppFile("./(super-admin)/admin/dashboard/page.tsx"),
    readAppFile("./app/dashboard/page.tsx"),
  ]);

  assert.doesNotMatch(rootLayout, /SuperAdminShell|EmpresaShell|features\/super-admin|features\/empresa/);
  assert.doesNotMatch(superAdminLayout, /SuperAdminShell/);
  assert.match(adminLayout, /RouteAccess ambiente="super-admin"/);
  assert.match(adminTemplate, /shell=\{SuperAdminShell\}/);
  assert.match(appLayout, /RouteAccess ambiente="empresa"/);
  assert.match(appTemplate, /shell=\{EmpresaShell\}/);
  assert.match(adminDashboardPage, /RouteAccess ambiente="super-admin"/);
  assert.match(adminDashboardPage, /DashboardScreen/);
  assert.match(empresaDashboardPage, /RouteAccess ambiente="empresa"/);
  assert.match(empresaDashboardPage, /EmpresaDashboardScreen/);
});

test("reutiliza o núcleo responsivo sem duplicar o shell administrativo", async () => {
  const [sharedShell, adminShell, empresaShell] = await Promise.all([
    readAppFile("../components/application-shell/application-shell.tsx"),
    readAppFile("../features/super-admin/shell/components/super-admin-shell.tsx"),
    readAppFile("../features/empresa/shell/components/empresa-shell.tsx"),
  ]);

  assert.match(adminShell, /ApplicationShell/);
  assert.match(empresaShell, /ApplicationShell/);
  assert.doesNotMatch(adminShell, /useState|usePathname|fixed inset-0 z-50/);
  assert.doesNotMatch(empresaShell, /useState|usePathname|fixed inset-0 z-50/);
  assert.match(sharedShell, /lg:block/);
  assert.match(sharedShell, /lg:hidden/);
  assert.match(sharedShell, /sidebarCollapsed/);
  assert.match(sharedShell, /Abrir menu principal/);
  assert.match(sharedShell, /Fechar menu principal/);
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
