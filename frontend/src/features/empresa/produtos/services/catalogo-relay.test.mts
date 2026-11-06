import assert from "node:assert/strict";
import test from "node:test";
import { relayCategorias, relayProdutos } from "./catalogo-relay.ts";
import { excluirProduto } from "./catalogo-actions-service.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const categoriaId = "33333333-3333-4333-8333-333333333333";
const token = "a".repeat(43);
const backendUrl = "http://127.0.0.1:3333";

test("BFF exclui somente o produto solicitado, sem payload, e neutraliza conflitos", async () => {
  const id = "44444444-4444-4444-8444-444444444444";
  const target = { empresaId, filialId, recurso: "produtos" as const, id };
  const url = `http://localhost:3000/api/empresa/empresas/${empresaId}/filiais/${filialId}/produtos/${id}`;
  const req = () => new Request(url, { method: "DELETE", headers: { Cookie: `korus_session=${token}`, Origin: "http://localhost:3000" } });
  const deleted = { id, excluidoEm: "2026-10-24T15:00:00.000Z" };
  const result = await relayCatalogoItem(req(), backendUrl, target, async (input, init) => {
    assert.equal(String(input), `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/produtos/${id}`);
    assert.equal(init?.method, "DELETE"); assert.equal(init?.body, undefined);
    assert.equal(new Headers(init?.headers).has("Content-Type"), false);
    return Response.json(deleted);
  });
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), deleted);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal((await relayCatalogoItem(new Request(url, { method: "DELETE", headers: { Cookie: `korus_session=${token}` } }), backendUrl, target)).status, 403);
  const conflict = await relayCatalogoItem(req(), backendUrl, target, async () => Response.json({ secret: "SQL interno" }, { status: 409 }));
  assert.deepEqual(await conflict.json(), { code: "CONFLICT" });
  assert.equal((await relayCatalogoItem(req(), backendUrl, target, async () => Response.json({ ...deleted, id: empresaId }))).status, 503);
  assert.equal((await relayCatalogoItem(req(), backendUrl, target, async () => Response.json({ id, excluidoEm: null }))).status, 503);
  assert.deepEqual(await excluirProduto(empresaId, filialId, id, async () => Response.json(deleted)), deleted);
  const streamRequest = (body: ReadableStream<Uint8Array>) => new Request(url, { method: "DELETE", headers: { Cookie: `korus_session=${token}`, Origin: "http://localhost:3000" }, body, duplex: "half" } as RequestInit);
  assert.equal((await relayCatalogoItem(streamRequest(new ReadableStream({ start(c) { c.close(); } })), backendUrl, target, async () => Response.json(deleted))).status, 200);
  const never: typeof fetch = async () => { throw Error("Não deve encaminhar conteúdo no DELETE"); };
  assert.equal((await relayCatalogoItem(streamRequest(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("{}")); c.close(); } })), backendUrl, target, never)).status, 400);
  assert.equal((await relayCatalogoItem(streamRequest(new ReadableStream()), backendUrl, target, never, 10)).status, 400);
});

function request(resource: string) {
  return new Request(`http://localhost:3000${resource}`, {
    headers: { Cookie: `korus_session=${token}` },
  });
}

test("encaminha filtros reais de produtos e categorias", async () => {
  const calls: string[] = [];
  const backendRequest: typeof fetch = async (input) => {
    calls.push(String(input));
    return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
  };
  const base = `/api/empresa/empresas/${empresaId}/filiais/${filialId}`;
  assert.equal((await relayProdutos(
    request(`${base}/produtos?busca=fone&categoriaId=${categoriaId}&condicao=SEMINOVO&pagina=1&limite=20`),
    backendUrl,
    empresaId,
    filialId,
    backendRequest,
  )).status, 200);
  assert.equal((await relayCategorias(
    request(`${base}/categorias?pagina=1&limite=100`),
    backendUrl,
    empresaId,
    filialId,
    backendRequest,
  )).status, 200);
  assert.deepEqual(calls, [
    `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/produtos?busca=fone&categoriaId=${categoriaId}&condicao=SEMINOVO&pagina=1&limite=20`,
    `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/categorias?pagina=1&limite=100`,
  ]);
});

test("bloqueia filtros, duplicidade e IDs fora do contrato", async () => {
  const never: typeof fetch = async () => { throw Error("chamada inesperada"); };
  const base = `/api/empresa/empresas/${empresaId}/filiais/${filialId}/produtos`;
  for (const query of [
    "?extra=1",
    "?busca=",
    "?pagina=0",
    "?limite=101",
    "?condicao=USADO",
    "?categoriaId=invalida",
    "?busca=a&busca=b",
  ]) {
    assert.equal((await relayProdutos(
      request(`${base}${query}`),
      backendUrl,
      empresaId,
      filialId,
      never,
    )).status, 400);
  }
  assert.equal((await relayProdutos(
    request(base), backendUrl, "empresa-invalida", filialId, never,
  )).status, 400);
});

test("normaliza sessão expirada e filial não autorizada sem vazar resposta do backend", async () => {
  const base = `/api/empresa/empresas/${empresaId}/filiais/${filialId}/produtos`;
  const expired = await relayProdutos(
    request(base),
    backendUrl,
    empresaId,
    filialId,
    async () => Response.json(
      { message: "detalhe interno da sessão" },
      { status: 401 },
    ),
  );
  assert.equal(expired.status, 401);
  assert.deepEqual(await expired.json(), { code: "SESSION_INVALID" });

  const forbidden = await relayProdutos(
    request(base),
    backendUrl,
    empresaId,
    filialId,
    async () => Response.json(
      { message: "filial de outro tenant" },
      { status: 403 },
    ),
  );
  assert.equal(forbidden.status, 403);
  assert.deepEqual(await forbidden.json(), { code: "ACCESS_DENIED" });
});
import { relayCatalogoItem } from "./catalogo-actions-relay.ts";

test("BFF de produtos/unidades exige Origin, sessão, corpo limitado e IDs válidos antes da rede", async () => {
  const target = { empresaId, filialId, recurso: "unidades-fisicas" as const };
  let calls = 0;
  const backendRequest: typeof fetch = async () => { calls++; return Response.json({}); };
  const make = (headers: Record<string, string>, body = JSON.stringify({ produtoId: empresaId, imeis: [] })) => new Request("http://localhost:3000/api/catalogo", {
    method: "POST", headers: { Cookie: `korus_session=${"a".repeat(43)}`, "Content-Type": "application/json", ...headers }, body,
  });
  assert.equal((await relayCatalogoItem(make({}), "http://localhost:3333", target, backendRequest)).status, 403);
  assert.equal((await relayCatalogoItem(make({ Origin: "http://evil.local" }), "http://localhost:3333", target, backendRequest)).status, 403);
  assert.equal((await relayCatalogoItem(make({ Origin: "http://localhost:3000", Cookie: "" }), "http://localhost:3333", target, backendRequest)).status, 401);
  for (const body of ["{", JSON.stringify({ produtoId: empresaId, imeis: null }), JSON.stringify({ produtoId: empresaId, imeis: ["490154203237519"] }), " ".repeat(65_537)]) {
    assert.equal((await relayCatalogoItem(make({ Origin: "http://localhost:3000" }, body), "http://localhost:3333", target, backendRequest)).status, 400);
  }
  assert.equal((await relayCatalogoItem(make({ Origin: "http://localhost:3000" }), "http://localhost:3333", { ...target, filialId: "invalid" }, backendRequest)).status, 400);
  assert.equal(calls, 0);
});

test("BFF preserva apenas cookie/Origin e neutraliza conflitos de IMEI sem consultar proprietários", async () => {
  const request = new Request("http://localhost:3000/api/catalogo", {
    method: "POST", headers: { Cookie: `korus_session=${"a".repeat(43)}; extra=secret`, Origin: "http://localhost:3000", "Content-Type": "application/json", Authorization: "ignored" },
    body: JSON.stringify({ produtoId: empresaId, imeis: [" 490154203237518 "] }),
  });
  const response = await relayCatalogoItem(request, "http://localhost:3333", { empresaId, filialId, recurso: "unidades-fisicas" }, async (url, init) => {
    assert.equal(String(url), `http://localhost:3333/empresas/${empresaId}/filiais/${filialId}/unidades-fisicas`);
    assert.deepEqual(init?.headers, { Cookie: `korus_session=${"a".repeat(43)}`, Origin: "http://localhost:3000", "Content-Type": "application/json" });
    assert.equal(init?.body, JSON.stringify({ produtoId: empresaId, imeis: ["490154203237518"] }));
    assert.equal(init?.redirect, "error");
    return Response.json({ message: "private tenant details", imei: "490154203237518" }, { status: 409 });
  });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { code: "CONFLICT" });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("BFF recusa unidade de outra filial e paginação/consultas manipuladas", async () => {
  const target = { empresaId, filialId, recurso: "unidades-fisicas" as const };
  const request = (query: string) => new Request(`http://localhost:3000/api/catalogo${query}`, { headers: { Cookie: `korus_session=${"a".repeat(43)}` } });
  for (const query of ["?produtoId=x", "?pagina=0", "?limite=101", "?pagina=1&pagina=2", "?empresaId=x"]) {
    assert.equal((await relayCatalogoItem(request(query), "http://localhost:3333", target, async () => { throw new Error("não deve consultar"); })).status, 400);
  }
  const result = await relayCatalogoItem(request("?pagina=1&limite=20"), "http://localhost:3333", target, async () => Response.json({
    itens: [{ id: empresaId, empresaId, filialId: empresaId, produtoId: empresaId, imeis: [], createdAt: "2026-10-23T00:00:00Z" }], total: 1, pagina: 1, limite: 20,
  }));
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { code: "SERVICE_UNAVAILABLE" });
});
