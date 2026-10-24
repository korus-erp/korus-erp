import assert from "node:assert/strict";
import test from "node:test";
import { relayCategorias, relayProdutos } from "./catalogo-relay.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const categoriaId = "33333333-3333-4333-8333-333333333333";
const token = "a".repeat(43);
const backendUrl = "http://127.0.0.1:3333";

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
