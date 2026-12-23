import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const readAppFile = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

test("mantém os shells atrás dos limites autenticados de cada ambiente", async () => {
  const [rootLayout, superAdminLayout, adminLayout, adminTemplate, appLayout, appTemplate, adminDashboardPage, empresaDashboardPage] = await Promise.all([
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
  assert.match(appLayout, /RouteAccess ambiente="empresa" shell=\{EmpresaShell\}/);
  assert.doesNotMatch(appTemplate, /shell=\{EmpresaShell\}/);
  assert.match(adminDashboardPage, /RouteAccess ambiente="super-admin"/);
  assert.match(adminDashboardPage, /DashboardScreen/);
  assert.match(empresaDashboardPage, /RouteAccess ambiente="empresa"/);
  assert.match(empresaDashboardPage, /EmpresaDashboardScreen/);
});

test("o favicon global fica fora da convenção que acrescenta um ícone em /app", async () => {
  const [rootLayout, appLayout] = await Promise.all([
    readAppFile("./layout.tsx"),
    readAppFile("./app/layout.tsx"),
  ]);

  await access(new URL("../../public/favicon.ico", import.meta.url));
  await assert.rejects(access(new URL("./favicon.ico", import.meta.url)), { code: "ENOENT" });
  assert.match(rootLayout, /icons:\s*\{\s*icon:\s*\{\s*url:\s*"\/favicon\.ico"/);
  assert.match(appLayout, /icons:\s*\{\s*icon:\s*\[\s*\]\s*\}/);
});

test("reutiliza o núcleo responsivo sem duplicar os shells por ambiente", async () => {
  const [sharedShell, adminShell, empresaShell, empresaNavigation] = await Promise.all([
    readAppFile("../components/application-shell/application-shell.tsx"),
    readAppFile("../features/super-admin/shell/components/super-admin-shell.tsx"),
    readAppFile("../features/empresa/shell/components/empresa-shell.tsx"),
    readAppFile("../features/empresa/shell/model/navigation.ts"),
  ]);

  assert.match(adminShell, /ApplicationShell/);
  assert.match(empresaShell, /ApplicationShell/);
  assert.match(adminShell, /profileAction=\{<LogoutMenuItem \/>\}/);
  assert.match(empresaShell, /profileAction=\{<LogoutMenuItem \/>\}/);
  assert.doesNotMatch(adminShell, /useState|usePathname|fixed inset-0 z-50/);
  assert.doesNotMatch(empresaShell, /useState|usePathname|fixed inset-0 z-50/);
  assert.doesNotMatch(sharedShell, /features\/session|LogoutButton/);
  assert.match(sharedShell, /\{profileAction\}/);
  assert.match(sharedShell, /lg:block/);
  assert.match(sharedShell, /lg:hidden/);
  assert.match(sharedShell, /sidebarCollapsed/);
  assert.match(sharedShell, /Abrir menu principal/);
  assert.match(sharedShell, /Fechar menu principal/);
  assert.match(empresaNavigation, /\/app\/dashboard/);
  assert.match(empresaNavigation, /\/app\/produtos/);
  assert.match(empresaNavigation, /\/app\/categorias/);
  assert.match(empresaNavigation, /\/app\/estoque/);
  assert.match(empresaNavigation, /href:\s*"\/app\/caixas"/);
  assert.match(empresaNavigation, /href:\s*"\/app\/vendas"/);
  assert.doesNotMatch(empresaNavigation, /Manutenção|protótipo/);
});

test("mantém categorias no ambiente da empresa sem acesso operacional do Super Admin", async () => {
  const [categoriesPage, routeAccess, sessionModel] = await Promise.all([
    readAppFile("./app/categorias/page.tsx"),
    readAppFile("../features/session/components/route-access.tsx"),
    readAppFile("../features/session/model/session.ts"),
  ]);

  assert.match(categoriesPage, /RouteAccess ambiente="empresa"/);
  assert.match(categoriesPage, /identity\.perfil !== "SUPER_ADMIN"/);
  assert.match(routeAccess, /protectedView/);
  assert.match(sessionModel, /perfil === "ADMINISTRADOR" \|\| perfil === "OPERACIONAL"/);
});

test("mantém as páginas oficiais protegidas por ambiente", async () => {
  const [adminLayout, appLayout, adminPage, appPage] = await Promise.all([
    readAppFile("./(super-admin)/admin/layout.tsx"),
    readAppFile("./app/layout.tsx"),
    readAppFile("./(super-admin)/admin/dashboard/page.tsx"),
    readAppFile("./app/dashboard/page.tsx"),
  ]);

  assert.match(adminLayout, /RouteAccess ambiente="super-admin"/);
  assert.match(appLayout, /RouteAccess ambiente="empresa"/);
  assert.match(adminPage, /RouteAccess ambiente="super-admin"/);
  assert.match(appPage, /RouteAccess ambiente="empresa"/);
});

test("sincroniza filtros de empresas com os parâmetros recebidos na navegação", async () => {
  const empresasPage = await readAppFile("./(super-admin)/admin/empresas/page.tsx");

  assert.match(empresasPage, /searchParams: Promise<Record<string, string \| string\[\] \| undefined>>/);
  assert.match(empresasPage, /key=\{params\.toString\(\)\}/);
  assert.match(empresasPage, /initialQuery=\{readEmpresasQuery\(params\)\}/);
});

test("mantém os documentos imprimíveis fora do shell da empresa", async () => {
  const [documentoPage, nextConfig] = await Promise.all([
    readAppFile("./documentos/ordens-servico/[osId]/[documento]/page.tsx"),
    readFile(new URL("../../next.config.ts", import.meta.url), "utf8"),
  ]);
  assert.match(documentoPage, /RouteAccess ambiente="empresa"/);
  assert.doesNotMatch(documentoPage, /EmpresaShell|shell=\{/);
  assert.match(documentoPage, /dynamic = "force-dynamic"/);
  assert.match(documentoPage, /fetchCache = "force-no-store"/);
  assert.match(documentoPage, /robots: \{ index: false, follow: false \}/);
  assert.match(documentoPage, /key=\{`\$\{route\.osId\}:\$\{route\.documento\}`\}/);
  assert.match(nextConfig, /source: "\/documentos\/:path\*"/);
  for (const header of ["Cache-Control", "Pragma", "Expires", "X-Frame-Options", "Referrer-Policy", "X-Robots-Tag", "X-Content-Type-Options", "Content-Security-Policy"]) {
    assert.match(nextConfig, new RegExp(`key: "${header}"`));
  }
});

test("RouteAccess redireciona no servidor somente para o destino resolvido", async () => {
  const routeAccess = await readAppFile(
    "../features/session/components/route-access.tsx",
  );

  assert.match(routeAccess, /import \{ redirect \} from "next\/navigation"/);
  assert.match(routeAccess, /view\.status === "login"\) redirect\("\/login"\)/);
  assert.match(routeAccess, /view\.status === "redirect"\) redirect\(view\.destination\)/);
  assert.doesNotMatch(routeAccess, /["']use client["']/);
});
