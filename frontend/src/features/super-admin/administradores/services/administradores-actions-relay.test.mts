import assert from "node:assert/strict";
import test from "node:test";
import { relayContaStatus, relayConviteStatus, relaySolicitarConvite } from "./administradores-actions-relay.ts";

const empresaId = "b03c6164-29dd-48e1-a0b2-9c3552ef23d9";
const usuarioId = "014675bc-d16f-4d2d-b6a7-687996784c26";
const origin = "http://localhost:3000";
const backendUrl = "http://127.0.0.1:3333";
const cookie = `korus_session=${"a".repeat(43)}`;
const never: typeof fetch = async () => { throw Error("backend não deve ser chamado"); };

function request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}${path}`, { method,
    headers: { Cookie: cookie, Origin: origin, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
const invitePath = `/api/super-admin/empresas/${empresaId}/administradores/${usuarioId}/convite`;
const requestPath = `/api/super-admin/administradores/${usuarioId}/convite`;
const blockPath = `/api/super-admin/usuarios/${usuarioId}/bloquear`;

test("consulta de convite usa destino fixo e projeta apenas estado e elegibilidade", async () => {
  const response = await relayConviteStatus(request("GET", invitePath), empresaId, usuarioId, backendUrl,
    async (input, init) => {
      assert.equal(String(input), `${backendUrl}/super-admin/empresas/${empresaId}/administradores/${usuarioId}/convite`);
      assert.equal(init?.method, "GET");
      assert.deepEqual([...new Headers(init?.headers).keys()], ["cookie"]);
      return Response.json({ estado: "ENVIADO", podeSolicitar: false, tokenHash: "segredo", expiraEm: "segredo" },
        { headers: { "Set-Cookie": "segredo=1" } });
    });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { estado: "ENVIADO", podeSolicitar: false });
  assert.equal(response.headers.get("Set-Cookie"), null);
  const empty = await relayConviteStatus(request("GET", invitePath), empresaId, usuarioId, backendUrl,
    async () => Response.json({ estado: null, podeSolicitar: true }));
  assert.deepEqual(await empty.json(), { estado: null, podeSolicitar: true });
});

test("solicitação de convite é separada do cadastro e confirma apenas o pedido", async () => {
  const response = await relaySolicitarConvite(request("POST", requestPath), usuarioId, backendUrl,
    async (input, init) => {
      assert.equal(String(input), `${backendUrl}/super-admin/administradores/${usuarioId}/convite`);
      assert.equal(init?.body, undefined);
      assert.equal(new Headers(init?.headers).get("Origin"), origin);
      return Response.json({ estado: "SOLICITADO", email: "segredo", token: "segredo" }, { status: 202 });
    });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { estado: "SOLICITADO" });
});

test("bloqueio de conta exige justificativa não vazia e projeta somente o estado confirmado", async () => {
  const response = await relayContaStatus(request("POST", blockPath, { justificativa: "  Acesso indevido  " }),
    usuarioId, "bloquear", backendUrl, async (input, init) => {
      assert.equal(String(input), `${backendUrl}/super-admin/usuarios/${usuarioId}/bloquear`);
      assert.deepEqual(JSON.parse(String(init?.body)), { justificativa: "Acesso indevido" });
      return Response.json({ id: usuarioId, estado: "BLOQUEADA", habilitada: true, senhaHash: "segredo" }, { status: 201 });
    });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: usuarioId, estado: "BLOQUEADA", habilitada: true });
  assert.equal((await relayContaStatus(request("POST", blockPath, { justificativa: "  " }), usuarioId,
    "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayContaStatus(request("POST", blockPath, { justificativa: "A", estado: "ATIVA" }), usuarioId,
    "bloquear", backendUrl, never)).status, 400);
});

test("ações rejeitam origem, sessão, identificador, query, corpo e respostas incoerentes", async () => {
  assert.equal((await relayConviteStatus(request("GET", `${invitePath}?x=1`), empresaId, usuarioId, backendUrl, never)).status, 400);
  assert.equal((await relayConviteStatus(request("GET", invitePath), empresaId, "inválido", backendUrl, never)).status, 400);
  assert.equal((await relayConviteStatus(request("GET", invitePath, undefined, { Cookie: "" }), empresaId, usuarioId, backendUrl, never)).status, 401);
  assert.equal((await relaySolicitarConvite(request("POST", requestPath, undefined, { Origin: "http://evil.test" }), usuarioId, backendUrl, never)).status, 403);
  assert.equal((await relaySolicitarConvite(request("POST", requestPath, {}), usuarioId, backendUrl, never)).status, 400);
  assert.equal((await relayContaStatus(request("POST", blockPath, { justificativa: "Motivo" }, { Cookie: "" }), usuarioId, "bloquear", backendUrl, never)).status, 401);
  assert.equal((await relayContaStatus(request("POST", blockPath, "x".repeat(8_193)), usuarioId, "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayConviteStatus(request("GET", invitePath), empresaId, usuarioId, backendUrl,
    async () => Response.json({ estado: "FICTICIO", podeSolicitar: true }))).status, 503);
  assert.equal((await relayContaStatus(request("POST", blockPath, { justificativa: "Motivo" }), usuarioId,
    "bloquear", backendUrl, async () => Response.json({ id: usuarioId, estado: "ATIVA", habilitada: true }, { status: 201 }))).status, 503);
  for (const status of [400, 401, 403, 404, 409]) {
    assert.equal((await relaySolicitarConvite(request("POST", requestPath), usuarioId, backendUrl,
      async () => new Response(null, { status }))).status, status);
  }
});
