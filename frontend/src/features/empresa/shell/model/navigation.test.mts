import assert from "node:assert/strict";
import test from "node:test";
import { empresaNavigationItems } from "./navigation.ts";

test("expõe somente a rota empresarial existente", () => {
  assert.deepEqual(empresaNavigationItems, [
    { label: "Dashboard", icon: "dashboard", href: "/app/dashboard" },
    { label: "Locais de estoque", icon: "building", href: "/app/locais" },
  ]);

  const labels = empresaNavigationItems.map(({ label }) => label);
  for (const inexistente of ["Produtos", "Estoque", "Vendas", "Caixa", "Manutenção"]) {
    assert.equal(labels.includes(inexistente), false);
  }
});
