import assert from "node:assert/strict";
import test from "node:test";
import { EMPRESA_BODY_LIMIT_BYTES, relayCreateEmpresa, relayEditEmpresa, relayGetEmpresa } from "./empresa-cadastro-relay.ts";

const id = "b03c6164-29dd-48e1-a0b2-9c3552ef23d9";
const origin = "http://localhost:3000";
const backendUrl = "http://127.0.0.1:3333";
const cookie = `korus_session=${"a".repeat(43)}`;
const item = { id, razaoSocial: "Exemplo Ltda", nomeFantasia: "Exemplo", cnpj: "11222333000181",
  status: "ATIVA", createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z" };
const cadastro = { razaoSocial: item.razaoSocial, nomeFantasia: item.nomeFantasia, cnpj: item.cnpj,
  primeiraFilial: { nome: "Matriz", cnpj: item.cnpj, endereco: "Rua A", contato: "email@exemplo.test" },
  administrador: { nome: "Administrador Exemplo", email: "Admin@exemplo.test" } };
const created = { ...item, administrador: { id: "014675bc-d16f-4d2d-b6a7-687996784c26", empresaId: id, estado: "PENDENTE_ATIVACAO" } };

function request(method: string, body?: unknown, headers: Record<string, string> = {}, path = "") {
  return new Request(`${origin}/api/super-admin/empresas${path}`, {
    method, headers: { Cookie: cookie, Origin: origin, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
const never: typeof fetch = async () => { throw Error("backend não deve receber requisição"); };

test("POST encaminha empresa, filial e administrador em uma única chamada com destino fixo e sessão protegida", async () => {
  let calls = 0;
  const response = await relayCreateEmpresa(request("POST", cadastro), backendUrl, async (input, init) => {
    calls++;
    assert.equal(String(input), `${backendUrl}/super-admin/empresas`);
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), cadastro);
    assert.deepEqual([...new Headers(init?.headers).keys()].sort(), ["content-type", "cookie", "origin"]);
    assert.equal(new Headers(init?.headers).get("Cookie"), cookie);
    assert.equal(init?.redirect, "error");
    return Response.json({ ...created, administrador: { ...created.administrador, token: "não vazar" }, extra: "não vazar" },
      { status: 201, headers: { "Set-Cookie": "segredo=nao" } });
  });
  assert.equal(calls, 1);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), created);
  assert.equal(response.headers.get("Set-Cookie"), null);
});

test("GET por UUID e PATCH parcial retornam somente dados administrativos", async () => {
  const get = await relayGetEmpresa(request("GET", undefined, {}, `/${id}`), id, backendUrl, async (input, init) => {
    assert.equal(String(input), `${backendUrl}/super-admin/empresas/${id}`);
    assert.equal(init?.method, "GET");
    return Response.json(item);
  });
  assert.equal(get.status, 200);
  assert.deepEqual(await get.json(), item);
  const edit = await relayEditEmpresa(request("PATCH", { nomeFantasia: " Nova Loja " }, {}, `/${id}`), id, backendUrl, async (_input, init) => {
    assert.equal(init?.body, JSON.stringify({ nomeFantasia: "Nova Loja" }));
    return Response.json({ ...item, nomeFantasia: "Nova Loja" });
  });
  assert.equal(edit.status, 200);
  assert.equal((await edit.json()).nomeFantasia, "Nova Loja");
});

test("rejeita método, origem, sessão, UUID, JSON malformado e campos desconhecidos", async () => {
  assert.equal((await relayCreateEmpresa(request("GET"), backendUrl, never)).status, 405);
  assert.equal((await relayCreateEmpresa(request("POST", cadastro, { Origin: "http://evil.test" }), backendUrl, never)).status, 403);
  assert.equal((await relayCreateEmpresa(request("POST", cadastro, { Cookie: "" }), backendUrl, never)).status, 401);
  assert.equal((await relayGetEmpresa(request("GET", undefined, {}, "/invalid"), "invalid", backendUrl, never)).status, 400);
  assert.equal((await relayEditEmpresa(request("PATCH", { nomeFantasia: "X" }, {}, `/${id}?outro=1`), id, backendUrl, never)).status, 400);
  for (const body of ["{", { ...cadastro, extra: true }, { ...cadastro, cnpj: "inválido" },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, cnpj: "00000000000191" } },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, nome: "" } },
    { ...cadastro, administrador: { ...cadastro.administrador, nome: "" } },
    { ...cadastro, administrador: { ...cadastro.administrador, email: "" } },
    { ...cadastro, administrador: { ...cadastro.administrador, email: "inválido" } },
    { ...cadastro, administrador: { ...cadastro.administrador, extra: true } },
    { ...cadastro, administrador: undefined }]) {
    assert.equal((await relayCreateEmpresa(request("POST", body), backendUrl, never)).status, 400);
  }
  for (const body of [{}, { status: "BLOQUEADA" }, { nomeFantasia: "" }, { cnpj: "inválido" }]) {
    assert.equal((await relayEditEmpresa(request("PATCH", body, {}, `/${id}`), id, backendUrl, never)).status, 400);
  }
});

test("limita corpo e tempo de stream antes de encaminhar", async () => {
  assert.equal((await relayCreateEmpresa(request("POST", "x".repeat(EMPRESA_BODY_LIMIT_BYTES + 1)), backendUrl, never)).status, 400);
  const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("{")); } });
  const slow = new Request(`${origin}/api/super-admin/empresas`, {
    method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" }, body: stream, duplex: "half",
  } as RequestInit & { duplex: "half" });
  assert.equal((await relayCreateEmpresa(slow, backendUrl, never, 10)).status, 400);
});

test("preserva códigos HTTP e rejeita resposta inválida, falha e timeout do backend", async () => {
  for (const status of [400, 401, 403, 409, 500]) {
    const result = await relayCreateEmpresa(request("POST", cadastro), backendUrl, async () => new Response(null, { status }));
    assert.equal(result.status, status === 500 ? 503 : status);
    if (status === 409) assert.deepEqual(await result.json(), { code: "CADASTRO_CONFLICT" });
  }
  for (const status of [400, 401, 403, 404, 409, 500]) {
    const result = await relayEditEmpresa(request("PATCH", { nomeFantasia: "Outro" }, {}, `/${id}`), id, backendUrl, async () => new Response(null, { status }));
    assert.equal(result.status, status === 500 ? 503 : status);
  }
  assert.equal((await relayGetEmpresa(request("GET", undefined, {}, `/${id}`), id, backendUrl, async () => new Response(null, { status: 404 }))).status, 404);
  assert.equal((await relayGetEmpresa(request("GET", undefined, {}, `/${id}`), id, backendUrl, async () => Response.json({ id }))).status, 503);
  assert.equal((await relayCreateEmpresa(request("POST", cadastro), backendUrl, async () => Response.json(item, { status: 201 }))).status, 503);
  assert.equal((await relayGetEmpresa(request("GET", undefined, {}, `/${id}`), id, backendUrl, async () => { throw Error("rede"); })).status, 503);
});
