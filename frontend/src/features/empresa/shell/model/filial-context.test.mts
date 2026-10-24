import assert from "node:assert/strict";
import test from "node:test";
import {
  isFilialAuthorizationContext,
  isFiliaisAtivas,
} from "./filial-context.ts";

test("aceita somente a projeção real de filiais ativas", () => {
  assert.equal(isFiliaisAtivas([
    { id: "11111111-1111-4111-8111-111111111111", nome: "Matriz" },
  ]), true);
  assert.equal(isFiliaisAtivas([{ id: "filial", nome: "" }]), false);
  assert.equal(isFiliaisAtivas({ itens: [] }), false);
});

test("valida o contexto de escrita devolvido pelo backend", () => {
  const context = {
    scope: "FILIAL",
    access: "READ_WRITE",
    usuarioId: "usuario-1",
    perfil: "ADMINISTRADOR",
    empresaId: "11111111-1111-4111-8111-111111111111",
    filialId: "22222222-2222-4222-8222-222222222222",
    state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" },
  };
  assert.equal(isFilialAuthorizationContext(context), true);
  assert.equal(isFilialAuthorizationContext({ ...context, access: "READ_ONLY" }), false);
  assert.equal(isFilialAuthorizationContext({ ...context, perfil: "SUPER_ADMIN" }), false);
});
