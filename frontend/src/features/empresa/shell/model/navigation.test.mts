import assert from "node:assert/strict";
import test from "node:test";
import { empresaNavigationItems } from "./navigation.ts";

test("expõe as rotas empresariais implementadas", () => {
  assert.deepEqual(empresaNavigationItems, [
    { label: "Dashboard", icon: "dashboard", href: "/app/dashboard" },
    { label: "Produtos", icon: "package", href: "/app/produtos" },
    { label: "Categorias", icon: "tag", href: "/app/categorias" },
    {
      label: "Estoque",
      icon: "layers",
      items: [
        { label: "Locais", icon: "building", href: "/app/locais" },
        { label: "Movimentações", icon: "package", href: "/app/estoque" },
      ],
    },
  ]);

  const labels = empresaNavigationItems.map(({ label }) => label);
  for (const inexistente of ["Vendas", "Caixa", "Manutenção"]) {
    assert.equal(labels.includes(inexistente), false);
  }
});
