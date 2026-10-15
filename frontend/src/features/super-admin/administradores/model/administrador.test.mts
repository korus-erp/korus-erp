import assert from "node:assert/strict";
import test from "node:test";
import { isAdministrador, isAdministradoresPage, normalizeCadastroAdministrador } from "./administrador.ts";

const item = {
  id: "014675bc-d16f-4d2d-b6a7-687996784c26", empresaId: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9",
  nome: "Admin", email: "Admin@empresa.test", estado: "PENDENTE_ATIVACAO", habilitada: false,
  createdAt: "2026-10-14T12:00:00.000Z", updatedAt: "2026-10-14T12:00:00.000Z",
};

test("cadastro espelha trim, limite e caixa do backend sem aceitar campos extras", () => {
  assert.deepEqual(normalizeCadastroAdministrador({ nome: ` ${"A".repeat(200)} `, email: " Admin@empresa.test " }),
    { nome: "A".repeat(200), email: "Admin@empresa.test" });
  for (const input of [
    { nome: "", email: item.email }, { nome: "A".repeat(201), email: item.email },
    { nome: "Admin", email: "" }, { nome: "Admin", email: "invalido" },
    { nome: "Admin", email: "x".repeat(255) }, { nome: "Admin", email: item.email, perfil: "SUPER_ADMIN" },
  ]) assert.equal(normalizeCadastroAdministrador(input), null);
});

test("projeções e página administrativas exigem campos válidos", () => {
  assert.equal(isAdministrador(item), true);
  assert.equal(isAdministrador({ ...item, estado: "OUTRO" }), false);
  assert.equal(isAdministradoresPage({ itens: [item], total: 1, pagina: 1, limite: 20 }), true);
  assert.equal(isAdministradoresPage({ itens: [item], total: 1, pagina: 0, limite: 20 }), false);
});
