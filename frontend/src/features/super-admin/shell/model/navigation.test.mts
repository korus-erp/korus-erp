import assert from "node:assert/strict";
import test from "node:test";
import { isNavigationItemActive, navigationItems } from "./navigation.ts";

test("oferece links apenas para Dashboard e Empresas", () => {
  assert.deepEqual(navigationItems.map(({ label }) => label), [
    "Dashboard", "Empresas", "Usuários", "Auditoria",
  ]);
  assert.deepEqual(
    navigationItems.filter(({ href }) => href).map(({ href }) => href),
    ["/admin/dashboard", "/admin/empresas"],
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
