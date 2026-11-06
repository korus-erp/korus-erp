import assert from "node:assert/strict";
import test from "node:test";
import {
  CategoriaRequestError,
  criarCategoria,
  editarCategoria,
  listarCategoriasPage,
} from "./categoria-service.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const outraEmpresaId = "22222222-2222-4222-8222-222222222222";
const filialId = "33333333-3333-4333-8333-333333333333";
const categoriaId = "44444444-4444-4444-8444-444444444444";
const timestamp = "2026-10-23T20:00:00.000Z";
const categoria = {
  id: categoriaId,
  empresaId,
  nome: "Celulares",
  createdAt: timestamp,
  updatedAt: timestamp,
};
const query = { busca: "cel", pagina: 1, limite: 20 };

test("lista pelo endpoint consolidado do administrador e pela filial operacional", async () => {
  const calls: string[] = [];
  const request: typeof fetch = async (input) => {
    calls.push(String(input));
    return Response.json({ itens: [categoria], total: 1, pagina: 1, limite: 20 });
  };
  await listarCategoriasPage(empresaId, null, query, undefined, request);
  await listarCategoriasPage(empresaId, filialId, query, undefined, request);
  assert.deepEqual(calls, [
    `/api/empresa/empresas/${empresaId}/categorias?busca=cel&pagina=1&limite=20`,
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias?busca=cel&pagina=1&limite=20`,
  ]);
});

test("cria e edita somente com os IDs do contexto e corpo normalizado", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const request: typeof fetch = async (input, init) => {
    calls.push({ path: String(input), init });
    return Response.json(
      { ...categoria, nome: JSON.parse(String(init?.body)).nome },
      { status: init?.method === "POST" ? 201 : 200 },
    );
  };
  await criarCategoria(empresaId, filialId, { nome: "  Capas  " }, request);
  await editarCategoria(
    empresaId,
    filialId,
    categoriaId,
    { nome: "Acessórios" },
    request,
  );
  assert.deepEqual(calls.map(({ path, init }) => ({
    path,
    method: init?.method,
    body: init?.body,
    credentials: init?.credentials,
  })), [
    {
      path: `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias`,
      method: "POST",
      body: JSON.stringify({ nome: "Capas" }),
      credentials: "same-origin",
    },
    {
      path: `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias/${categoriaId}`,
      method: "PATCH",
      body: JSON.stringify({ nome: "Acessórios" }),
      credentials: "same-origin",
    },
  ]);
});

test("rejeita resposta de outro tenant e classifica erros HTTP", async () => {
  await assert.rejects(
    listarCategoriasPage(empresaId, null, query, undefined, async () =>
      Response.json({
        itens: [{ ...categoria, empresaId: outraEmpresaId }],
        total: 1,
        pagina: 1,
        limite: 20,
      })),
    (error) => error instanceof CategoriaRequestError && error.kind === "unavailable",
  );
  for (const [status, kind] of [
    [400, "invalid"],
    [401, "unauthenticated"],
    [403, "forbidden"],
  ] as const) {
    await assert.rejects(
      listarCategoriasPage(
        empresaId,
        null,
        query,
        undefined,
        async () => Response.json({}, { status }),
      ),
      (error) => error instanceof CategoriaRequestError && error.kind === kind,
    );
  }
});
