import assert from "node:assert/strict";
import test from "node:test";
import "./administradores-actions-relay.test.mts";
import { MAX_ADMIN_BODY_BYTES, relayAdministradorDetail, relayAdministradores } from "./administradores-relay.ts";

const empresaId = "b03c6164-29dd-48e1-a0b2-9c3552ef23d9";
const usuarioId = "014675bc-d16f-4d2d-b6a7-687996784c26";
const origin = "http://localhost:3000";
const backendUrl = "http://127.0.0.1:3333";
const cookie = `korus_session=${"a".repeat(43)}`;
const item = { id: usuarioId, empresaId, nome: "Admin", email: "Admin@empresa.test", estado: "PENDENTE_ATIVACAO",
  habilitada: false, createdAt: "2026-10-14T12:00:00.000Z", updatedAt: "2026-10-14T12:00:00.000Z" };
const created = { id: usuarioId, empresaId, estado: "PENDENTE_ATIVACAO" };
const body = { nome: " Admin ", email: " Admin@empresa.test " };

function request(method: string, suffix = "", payload?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/super-admin/empresas/${empresaId}/administradores${suffix}`, {
    method, headers: { Cookie: cookie, Origin: origin,
      ...(payload === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    ...(payload === undefined ? {} : { body: typeof payload === "string" ? payload : JSON.stringify(payload) }),
  });
}
const never: typeof fetch = async () => { throw Error("backend não deve receber requisição"); };

test("GET lista com página no backend e projeta somente os oito campos", async () => {
  const response = await relayAdministradores(request("GET", "?pagina=2&limite=20"), empresaId, "GET", backendUrl,
    async (input, init) => {
      assert.equal(String(input), `${backendUrl}/super-admin/empresas/${empresaId}/administradores?pagina=2&limite=20`);
      assert.equal(init?.method, "GET");
      assert.deepEqual([...new Headers(init?.headers).keys()], ["cookie"]);
      assert.equal(new Headers(init?.headers).get("Cookie"), cookie);
      assert.equal(init?.redirect, "error");
      return Response.json({ itens: [{ ...item, senhaHash: "segredo", token: "segredo", filialId: usuarioId }],
        total: 21, pagina: 2, limite: 20 }, { headers: { "Set-Cookie": "segredo=1" } });
    });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { itens: [item], total: 21, pagina: 2, limite: 20 });
  assert.equal(response.headers.get("Set-Cookie"), null);
});

test("GET individual valida os dois UUIDs e projeta somente dados administrativos", async () => {
  const response = await relayAdministradorDetail(request("GET", `/${usuarioId}`), empresaId, usuarioId, backendUrl,
    async (input) => {
      assert.equal(String(input), `${backendUrl}/super-admin/empresas/${empresaId}/administradores/${usuarioId}`);
      return Response.json({ ...item, senhaHash: "segredo", convite: "segredo" });
    });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), item);
  assert.equal((await relayAdministradorDetail(request("GET", `/${usuarioId}`), empresaId, "inválido", backendUrl, never)).status, 400);
  assert.equal((await relayAdministradorDetail(request("GET", `/${usuarioId}`), "inválido", usuarioId, backendUrl, never)).status, 400);
  const upper = await relayAdministradorDetail(request("GET", `/${usuarioId.toUpperCase()}`),
    empresaId.toUpperCase(), usuarioId.toUpperCase(), backendUrl, async () => Response.json(item));
  assert.equal(upper.status, 200);
});

test("POST cria uma conta pendente, com destino fixo e corpo estrito", async () => {
  let calls = 0;
  const response = await relayAdministradores(request("POST", "", body), empresaId, "POST", backendUrl,
    async (input, init) => {
      calls++;
      assert.equal(String(input), `${backendUrl}/super-admin/empresas/${empresaId}/administradores`);
      assert.deepEqual(JSON.parse(String(init?.body)), { nome: "Admin", email: "Admin@empresa.test" });
      assert.deepEqual([...new Headers(init?.headers).keys()].sort(), ["content-type", "cookie", "origin"]);
      return Response.json({ ...created, token: "segredo" }, { status: 201 });
    });
  assert.equal(calls, 1);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), created);
});

test("relays rejeitam sessão, origem, métodos, parâmetros, JSON e campos extras", async () => {
  assert.equal((await relayAdministradores(request("PUT", "", body), empresaId, "POST", backendUrl, never)).status, 405);
  assert.equal((await relayAdministradorDetail(request("POST", `/${usuarioId}`, body), empresaId, usuarioId, backendUrl, never)).status, 405);
  assert.equal((await relayAdministradores(request("GET"), "inválido", "GET", backendUrl, never)).status, 400);
  assert.equal((await relayAdministradores(request("GET", "?pagina=0"), empresaId, "GET", backendUrl, never)).status, 400);
  assert.equal((await relayAdministradores(request("GET", "?pagina=100001"), empresaId, "GET", backendUrl, never)).status, 400);
  assert.equal((await relayAdministradores(request("GET", "?limite=101"), empresaId, "GET", backendUrl, never)).status, 400);
  assert.equal((await relayAdministradores(request("GET", "?pagina=1&pagina=2"), empresaId, "GET", backendUrl, never)).status, 400);
  assert.equal((await relayAdministradores(request("GET", "?estado=ATIVA"), empresaId, "GET", backendUrl, never)).status, 400);
  assert.equal((await relayAdministradorDetail(request("GET", `/${usuarioId}?extra=1`), empresaId, usuarioId, backendUrl, never)).status, 400);
  assert.equal((await relayAdministradores(request("POST", "", body, { Origin: "http://evil.test" }), empresaId, "POST", backendUrl, never)).status, 403);
  assert.equal((await relayAdministradores(request("POST", "", body, { Cookie: "" }), empresaId, "POST", backendUrl, never)).status, 401);
  assert.equal((await relayAdministradores(request("GET", "", undefined, { Cookie: "" }), empresaId, "GET", backendUrl, never)).status, 401);
  assert.equal((await relayAdministradorDetail(request("GET", `/${usuarioId}`, undefined, { Cookie: "" }), empresaId, usuarioId, backendUrl, never)).status, 401);
  for (const payload of ["{", { ...body, perfil: "SUPER_ADMIN" }, { ...body, nome: "" },
    { ...body, email: "" }, { ...body, email: "inválido" }]) {
    assert.equal((await relayAdministradores(request("POST", "", payload), empresaId, "POST", backendUrl, never)).status, 400);
  }
});

test("POST limita corpo e tempo de stream antes de encaminhar", async () => {
  assert.equal((await relayAdministradores(request("POST", "", "x".repeat(MAX_ADMIN_BODY_BYTES + 1)),
    empresaId, "POST", backendUrl, never)).status, 400);
  const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("{")); } });
  const slow = new Request(`${origin}/api/super-admin/empresas/${empresaId}/administradores`, {
    method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
    body: stream, duplex: "half",
  } as RequestInit & { duplex: "half" });
  assert.equal((await relayAdministradores(slow, empresaId, "POST", backendUrl, never, 10)).status, 400);
});

test("relays preservam erros conhecidos e rejeitam resposta inesperada", async () => {
  for (const status of [400, 401, 403, 404, 409, 500]) {
    const response = await relayAdministradores(request("POST", "", body), empresaId, "POST", backendUrl,
      async () => new Response(null, { status }));
    assert.equal(response.status, status);
  }
  for (const status of [400, 401, 403, 404, 500]) {
    const response = await relayAdministradorDetail(request("GET", `/${usuarioId}`), empresaId, usuarioId, backendUrl,
      async () => new Response(null, { status }));
    assert.equal(response.status, status);
  }
  assert.equal((await relayAdministradores(request("GET"), empresaId, "GET", backendUrl,
    async () => Response.json({ itens: [{ ...item, empresaId: usuarioId }], total: 1, pagina: 1, limite: 20 }))).status, 503);
  assert.equal((await relayAdministradorDetail(request("GET", `/${usuarioId}`), empresaId, usuarioId, backendUrl,
    async () => Response.json({ ...item, id: empresaId }))).status, 503);
  assert.equal((await relayAdministradores(request("GET"), empresaId, "GET", backendUrl,
    async () => { throw Error("timeout"); })).status, 503);
});
