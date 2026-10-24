import assert from "node:assert/strict";
import test from "node:test";
import { empresaNavigationItems } from "./navigation.ts";

test("expõe as rotas empresariais implementadas", () => {
  assert.deepEqual(empresaNavigationItems, [
    { label: "Dashboard", icon: "dashboard", href: "/app/dashboard" },
    { label: "Produtos", icon: "package", href: "/app/produtos" },
    { label: "Categorias", icon: "tag", href: "/app/categorias" },
    { label: "Locais de estoque", icon: "building", href: "/app/locais" },
  ]);

  const labels = empresaNavigationItems.map(({ label }) => label);
  for (const inexistente of ["Estoque", "Vendas", "Caixa", "Manutenção"]) {
    assert.equal(labels.includes(inexistente), false);
  }
});
