import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_EMPRESAS_QUERY } from "../model/empresa-list-item.ts";
import { reloadEmpresasAfterStatusChange } from "./empresas-service.ts";
import { changeEmpresaStatus } from "./http-empresas-service.ts";

const id = "b03c6164-29dd-48e1-a0b2-9c3552ef23d9";
const item = {
  id, razaoSocial: "Exemplo Ltda", nomeFantasia: "Exemplo", cnpj: "11222333000181",
  status: "BLOQUEADA", createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z",
};

test("consulta a API após confirmação real e preserva os filtros na atualização", async () => {
  const calls: string[] = [];
  const query = { ...DEFAULT_EMPRESAS_QUERY, busca: "Loja", status: "ATIVA" as const, pagina: 2, limite: 1 };
  await changeEmpresaStatus(id, "bloquear", "Motivo formal", async () => {
    calls.push("POST");
    return Response.json(item, { status: 201 });
  });
  const result = await reloadEmpresasAfterStatusChange(async (received) => {
    calls.push("GET");
    assert.deepEqual(received, query);
    return { itens: [], total: 1, pagina: 2, limite: 1 };
  }, query);
  assert.deepEqual(calls, ["POST", "GET"]);
  assert.deepEqual(result.query, { ...query, pagina: 1 });
  assert.deepEqual(result.page.itens, []);
});
