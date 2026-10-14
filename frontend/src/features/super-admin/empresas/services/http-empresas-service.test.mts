import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_EMPRESAS_QUERY } from "../model/empresa-list-item.ts";
import { EmpresasRequestError, changeEmpresaStatus, listEmpresas } from "./http-empresas-service.ts";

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

test("POST de bloqueio e desbloqueio usa rota same-origin sem acessar cookie", async () => {
  for (const [action, status] of [["bloquear", "BLOQUEADA"], ["desbloquear", "ATIVA"]] as const) {
    const request: typeof fetch = async (input, init) => {
      assert.equal(input, `/api/super-admin/empresas/${item.id}/${action}`);
      assert.equal(init?.method, "POST");
      assert.equal(init?.credentials, "same-origin");
      assert.equal(init?.cache, "no-store");
      assert.equal(new Headers(init?.headers).get("Content-Type"), "application/json");
      assert.equal(init?.body, JSON.stringify({ justificativa: "Motivo formal" }));
      assert.equal(new Headers(init?.headers).get("Cookie"), null);
      return Response.json({ ...item, status }, { status: 201 });
    };
    assert.equal((await changeEmpresaStatus(item.id, action, "  Motivo formal  ", request)).status, status);
  }
});

test("classifica erros de mutação e não aceita resposta com empresa ou status diferente", async () => {
  for (const [status, kind] of [
    [400, "invalid-request"], [401, "unauthenticated"], [403, "forbidden"],
    [404, "not-found"], [409, "conflict"], [500, "unavailable"],
  ] as const) {
    await assert.rejects(changeEmpresaStatus(item.id, "bloquear", "Motivo formal", async () => new Response(null, { status })),
      (error) => error instanceof EmpresasRequestError && error.kind === kind);
  }
  for (const request of [
    async () => { throw Error("rede"); },
    async () => Response.json({ ...item, status: "ATIVA" }, { status: 201 }),
    async () => Response.json({ ...item, id: "outra" }, { status: 201 }),
  ] as typeof fetch[]) {
    await assert.rejects(changeEmpresaStatus(item.id, "bloquear", "Motivo formal", request),
      (error) => error instanceof EmpresasRequestError && error.kind === "unavailable");
  }
});

test("não envia justificativa inválida", async () => {
  await assert.rejects(changeEmpresaStatus(item.id, "bloquear", "curta", async () => {
    throw Error("Não deveria requisitar");
  }), (error) => error instanceof EmpresasRequestError && error.kind === "invalid-query");
});
