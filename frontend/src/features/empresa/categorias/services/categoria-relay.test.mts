import assert from "node:assert/strict";
import test from "node:test";
import {
  relayCategoriasConsolidadas,
  relayCriarCategoria,
  relayEditarCategoria,
  relayListaCategorias,
} from "./categoria-relay.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const outraEmpresaId = "22222222-2222-4222-8222-222222222222";
const filialId = "33333333-3333-4333-8333-333333333333";
const categoriaId = "44444444-4444-4444-8444-444444444444";
const token = "a".repeat(43);
const backendUrl = "http://127.0.0.1:3333";
const timestamp = "2026-10-23T20:00:00.000Z";

function browserRequest(
  path: string,
  method: "GET" | "POST" | "PATCH" = "GET",
  body?: unknown,
) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      Cookie: `korus_session=${token}`,
      ...(method === "GET"
        ? {}
        : { Origin: "http://localhost:3000", "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function categoria(empresa = empresaId, nome = "Celulares") {
  return {
    id: categoriaId,
    empresaId: empresa,
    nome,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

test("encaminha listagens por filial e consolidada preservando apenas a sessão", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const backendRequest: typeof fetch = async (input, init) => {
    calls.push({ path: String(input), init });
    return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
  };
  const query = "?busca=cel&pagina=1&limite=20";
  await relayListaCategorias(
    browserRequest(`/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias${query}`),
    backendUrl,
    empresaId,
    filialId,
    backendRequest,
  );
  await relayCategoriasConsolidadas(
    browserRequest(`/api/empresa/empresas/${empresaId}/categorias${query}`),
    backendUrl,
    empresaId,
    backendRequest,
  );
  assert.deepEqual(calls.map(({ path, init }) => ({
    path,
    method: init?.method,
    cookie: (init?.headers as Record<string, string>).Cookie,
  })), [
    {
      path: `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/categorias${query}`,
      method: "GET",
      cookie: `korus_session=${token}`,
    },
    {
      path: `${backendUrl}/empresas/${empresaId}/categorias${query}`,
      method: "GET",
      cookie: `korus_session=${token}`,
    },
  ]);
});

test("encaminha criação e edição com corpo mínimo e Origin", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const backendRequest: typeof fetch = async (input, init) => {
    calls.push({ path: String(input), init });
    const nome = JSON.parse(String(init?.body)).nome;
    return Response.json(categoria(empresaId, nome), {
      status: init?.method === "POST" ? 201 : 200,
    });
  };
  const base = `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias`;
  assert.equal((await relayCriarCategoria(
    browserRequest(base, "POST", { nome: "  Capas  " }),
    backendUrl,
    empresaId,
    filialId,
    backendRequest,
  )).status, 201);
  assert.equal((await relayEditarCategoria(
    browserRequest(`${base}/${categoriaId}`, "PATCH", { nome: "Acessórios" }),
    backendUrl,
    empresaId,
    filialId,
    categoriaId,
    backendRequest,
  )).status, 200);
  assert.deepEqual(calls.map(({ path, init }) => ({
    path,
    method: init?.method,
    origin: (init?.headers as Record<string, string>).Origin,
    body: init?.body,
  })), [
    {
      path: `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/categorias`,
      method: "POST",
      origin: "http://localhost:3000",
      body: JSON.stringify({ nome: "Capas" }),
    },
    {
      path: `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/categorias/${categoriaId}`,
      method: "PATCH",
      origin: "http://localhost:3000",
      body: JSON.stringify({ nome: "Acessórios" }),
    },
  ]);
});

test("rejeita corpo extra, sessão ausente e Origin inválido antes do backend", async () => {
  const never: typeof fetch = async () => { throw Error("chamada inesperada"); };
  const base = `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias`;
  assert.equal((await relayCriarCategoria(
    browserRequest(base, "POST", { nome: "Capas", empresaId }),
    backendUrl,
    empresaId,
    filialId,
    never,
  )).status, 400);
  assert.equal((await relayCriarCategoria(
    new Request(`http://localhost:3000${base}`, {
      method: "POST",
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify({ nome: "Capas" }),
    }),
    backendUrl,
    empresaId,
    filialId,
    never,
  )).status, 401);
  const wrongOrigin = browserRequest(base, "POST", { nome: "Capas" });
  wrongOrigin.headers.set("Origin", "https://hostile.example");
  assert.equal((await relayCriarCategoria(
    wrongOrigin,
    backendUrl,
    empresaId,
    filialId,
    never,
  )).status, 403);
});

test("normaliza autorização e rejeita resposta pertencente a outro tenant", async () => {
  const base = `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias`;
  const forbidden = await relayCriarCategoria(
    browserRequest(base, "POST", { nome: "Capas" }),
    backendUrl,
    empresaId,
    filialId,
    async () => Response.json({ message: "detalhe interno" }, { status: 403 }),
  );
  assert.equal(forbidden.status, 403);
  assert.deepEqual(await forbidden.json(), { code: "ACCESS_DENIED" });
  const crossTenant = await relayCriarCategoria(
    browserRequest(base, "POST", { nome: "Capas" }),
    backendUrl,
    empresaId,
    filialId,
    async () => Response.json(categoria(outraEmpresaId), { status: 201 }),
  );
  assert.equal(crossTenant.status, 503);
  assert.deepEqual(await crossTenant.json(), { code: "SERVICE_UNAVAILABLE" });
});
