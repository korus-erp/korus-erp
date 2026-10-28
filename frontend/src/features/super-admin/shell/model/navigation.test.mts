import assert from "node:assert/strict";
import test from "node:test";
import { isNavigationItemActive, navigationItems } from "./navigation.ts";

test("oferece links para Dashboard, Empresas e configuração de e-mail", () => {
  assert.deepEqual(navigationItems.map(({ label }) => label), [
    "Dashboard", "Empresas", "Usuários", "Auditoria", "E-mail",
  ]);
  assert.deepEqual(
    navigationItems.filter(({ href }) => href).map(({ href }) => href),
    ["/admin/dashboard", "/admin/empresas", "/admin/email"],
  );
});

test("destaca somente a rota ativa e suas subrotas", () => {
  assert.equal(isNavigationItemActive("/admin/dashboard", "/admin/dashboard"), true);
  assert.equal(isNavigationItemActive("/admin/empresas", "/admin/empresas"), true);
  assert.equal(isNavigationItemActive("/admin/empresas/123", "/admin/empresas"), true);
  assert.equal(isNavigationItemActive("/admin/empresas", "/admin/dashboard"), false);
  assert.equal(isNavigationItemActive("/admin/dashboard-extra", "/admin/dashboard"), false);
  assert.equal(isNavigationItemActive("/admin/usuarios", undefined), false);
});
