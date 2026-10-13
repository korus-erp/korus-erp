import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_EMPRESAS_QUERY } from "../model/empresa-list-item.ts";
import { EmpresasRequestError, listEmpresas } from "./http-empresas-service.ts";

const item = {
  id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9", razaoSocial: "Exemplo Ltda",
  nomeFantasia: "Exemplo", cnpj: "11222333000181", status: "ATIVA",
  createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z",
};

test("consulta rota same-origin com filtros e paginação, sem cookie no JavaScript", async () => {
  const request: typeof fetch = async (input, init) => {
    assert.equal(input, "/api/super-admin/empresas?busca=Loja&cnpj=11222333000181&status=ATIVA&pagina=2&limite=20");
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).get("Cookie"), null);
    return Response.json({ itens: [item], total: 21, pagina: 2, limite: 20 });
  };
  assert.equal((await listEmpresas({ ...DEFAULT_EMPRESAS_QUERY, busca: "Loja", cnpj: item.cnpj, status: "ATIVA", pagina: 2 }, undefined, request)).itens[0]?.status, "ATIVA");
});

test("aceita resultado vazio e status bloqueada", async () => {
  const empty: typeof fetch = async () => Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
  assert.deepEqual((await listEmpresas(DEFAULT_EMPRESAS_QUERY, undefined, empty)).itens, []);
  const blocked: typeof fetch = async () => Response.json({ itens: [{ ...item, status: "BLOQUEADA" }], total: 1, pagina: 1, limite: 20 });
  assert.equal((await listEmpresas(DEFAULT_EMPRESAS_QUERY, undefined, blocked)).itens[0]?.status, "BLOQUEADA");
});

test("classifica erros HTTP, rede e resposta inválida sem usar fixture", async () => {
  for (const [status, kind] of [[401, "unauthenticated"], [403, "forbidden"], [400, "invalid-query"], [500, "unavailable"]] as const) {
    await assert.rejects(listEmpresas(DEFAULT_EMPRESAS_QUERY, undefined, async () => new Response(null, { status })),
      (error) => error instanceof EmpresasRequestError && error.kind === kind);
  }
  for (const request of [
    async () => { throw new Error("rede"); },
    async () => Response.json({ itens: [{ ...item, status: "OUTRO" }], total: 1, pagina: 1, limite: 20 }),
  ] as typeof fetch[]) {
    await assert.rejects(listEmpresas(DEFAULT_EMPRESAS_QUERY, undefined, request),
      (error) => error instanceof EmpresasRequestError && error.kind === "unavailable");
  }
});
