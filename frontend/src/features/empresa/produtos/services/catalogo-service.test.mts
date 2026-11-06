import assert from "node:assert/strict";
import test from "node:test";
import { listarCategorias } from "./catalogo-service.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const timestamp = "2026-10-23T20:00:00.000Z";

test("pagina todas as categorias reais antes de montar o filtro", async () => {
  const calls: string[] = [];
  const request: typeof fetch = async (input) => {
    calls.push(String(input));
    const pagina = calls.length;
    return Response.json({
      itens: [{
        id: `${pagina}1111111-1111-4111-8111-111111111111`,
        empresaId,
        nome: `Categoria ${pagina}`,
        createdAt: timestamp,
        updatedAt: timestamp,
      }],
      total: 2,
      pagina,
      limite: 100,
    });
  };
  const categorias = await listarCategorias(empresaId, filialId, undefined, request);
  assert.equal(categorias.length, 2);
  assert.deepEqual(calls, [
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias?pagina=1&limite=100`,
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias?pagina=2&limite=100`,
  ]);
});
import { salvarProduto, registrarUnidade, listarUnidades } from "./catalogo-actions-service.ts";
import { CatalogoRequestError } from "./catalogo-service.ts";

test("registra unidade real pelo contrato, classifica colisão sem expor a resposta e recusa escopo alheio", async () => {
  const produtoId = "44444444-4444-4444-8444-444444444444";
  const unidade = { id: "55555555-5555-4555-8555-555555555555", empresaId, filialId, produtoId, imeis: ["000000000000000"], conferida: false, classificacaoAtual: null, localAtualId: null, createdAt: timestamp };
  let sent: RequestInit | undefined;
  const created = await registrarUnidade(empresaId, filialId, { produtoId, imeis: unidade.imeis }, async (_url, init) => {
    sent = init;
    return Response.json(unidade, { status: 201 });
  });
  assert.equal(created.id, unidade.id);
  assert.equal(sent?.method, "POST");
  assert.equal(sent?.credentials, "same-origin");
  assert.equal(sent?.body, JSON.stringify({ produtoId, imeis: unidade.imeis }));
  await assert.rejects(registrarUnidade(empresaId, filialId, { produtoId, imeis: [] }, async () =>
    Response.json({ secret: "foreign tenant IMEI" }, { status: 409 })), (error: unknown) =>
    error instanceof CatalogoRequestError && error.kind === "conflict" && !error.message.includes("foreign"));
  await assert.rejects(listarUnidades(empresaId, filialId, produtoId, 1, undefined, async () =>
    Response.json({ itens: [{ ...unidade, empresaId: filialId }], pagina: 1, limite: 20, total: 1 })), (error: unknown) =>
    error instanceof CatalogoRequestError && error.kind === "unavailable");
});

test("produto inválido não chega à rede e erros de sessão/autorização são classificados", async () => {
  let calls = 0;
  const request: typeof fetch = async () => { calls++; return Response.json({}); };
  await assert.rejects(salvarProduto(empresaId, filialId, null, { nome: "", categoriaId: empresaId, precoVenda: "10.00" }, request));
  assert.equal(calls, 0);
  for (const [status, kind] of [[400, "invalid"], [401, "unauthenticated"], [403, "forbidden"], [404, "not-found"], [409, "conflict"], [500, "unavailable"]] as const) {
    await assert.rejects(registrarUnidade(empresaId, filialId, { produtoId: empresaId, imeis: [] }, async () => Response.json({}, { status })),
      (error: unknown) => error instanceof CatalogoRequestError && error.kind === kind);
  }
});
