import assert from "node:assert/strict";
import test from "node:test";
import { MAX_STATUS_BODY_BYTES, relayEmpresaStatus } from "./empresa-status-relay.ts";

const id = "b03c6164-29dd-48e1-a0b2-9c3552ef23d9";
const token = "a".repeat(43);
const backendUrl = "http://127.0.0.1:3333";
const origin = "http://localhost:3000";
const payload = JSON.stringify({ justificativa: "  Motivo formal  " });
const item = {
  id, razaoSocial: "Exemplo Ltda", nomeFantasia: "Exemplo",
  cnpj: "11222333000181", status: "BLOQUEADA",
  createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z",
};

function browserRequest(action: string, options: RequestInit = {}) {
  return new Request(`${origin}/api/super-admin/empresas/${id}/${action}`, {
    method: "POST",
    headers: { Cookie: `korus_session=${token}; tema=claro`, Origin: origin, "Content-Type": "application/json" },
    body: payload,
    ...options,
  });
}

function streamRequest(body: ReadableStream<Uint8Array>, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/super-admin/empresas/${id}/bloquear`, {
    method: "POST",
    headers: { Cookie: `korus_session=${token}`, Origin: origin, "Content-Type": "application/json", ...headers },
    body,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}

test("encaminha apenas a ação fixa, sessão opaca e origem confiável", async () => {
  for (const [action, status] of [["bloquear", "BLOQUEADA"], ["desbloquear", "ATIVA"]] as const) {
    const backendRequest: typeof fetch = async (input, init) => {
      assert.equal(String(input), `${backendUrl}/super-admin/empresas/${id}/${action}`);
      assert.equal(init?.method, "POST");
      assert.equal(init?.cache, "no-store");
      assert.equal(init?.redirect, "error");
      assert.equal(new Headers(init?.headers).get("Cookie"), `korus_session=${token}`);
      assert.equal(new Headers(init?.headers).get("Origin"), origin);
      assert.equal(new Headers(init?.headers).get("Content-Type"), "application/json");
      assert.equal(init?.body, JSON.stringify({ justificativa: "Motivo formal" }));
      assert.equal(new Headers(init?.headers).has("Authorization"), false);
      return Response.json({ ...item, status }, { status: 201, headers: { "Set-Cookie": "segredo=nao-repassar" } });
    };
    const response = await relayEmpresaStatus(browserRequest(action), id, action, backendUrl, backendRequest);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("Set-Cookie"), null);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await response.json(), { ...item, status });
  }
});

test("rejeita método, UUID, origem e corpo inválidos antes do backend", async () => {
  const never: typeof fetch = async () => { throw Error("backend não deve receber requisição"); };
  assert.equal((await relayEmpresaStatus(new Request(`${origin}/api/super-admin/empresas/${id}/bloquear`, { method: "GET" }), id, "bloquear", backendUrl, never)).status, 405);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear"), "invalid-id", "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayEmpresaStatus(new Request(`${origin}/api/super-admin/empresas/${id}/bloquear?url=outra`, { method: "POST", headers: { Cookie: `korus_session=${token}`, Origin: origin } }), id, "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { body: "{}" }), id, "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { body: "texto" }), id, "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { body: null }), id, "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { body: JSON.stringify({ justificativa: "Motivo formal", extra: 1 }) }), id, "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { body: JSON.stringify({ justificativa: 123 }) }), id, "bloquear", backendUrl, never)).status, 400);
  for (const value of ["", " ".repeat(20), "x".repeat(9), "x".repeat(501)]) {
    assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { body: JSON.stringify({ justificativa: value }) }), id, "bloquear", backendUrl, never)).status, 400);
  }
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { headers: { Cookie: `korus_session=${token}`, Origin: origin } }), id, "bloquear", backendUrl, never)).status, 400);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { headers: { Cookie: `korus_session=${token}` } }), id, "bloquear", backendUrl, never)).status, 403);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { headers: { Cookie: `korus_session=${token}`, Origin: "http://evil.example" } }), id, "bloquear", backendUrl, never)).status, 403);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear", { headers: { Origin: origin } }), id, "bloquear", backendUrl, never)).status, 401);
});

test("rejeita POST com stream de corpo vazio como o Next pode entregar", async () => {
  const request = browserRequest("bloquear", { body: "" });
  assert.notEqual(request.body, null);
  const response = await relayEmpresaStatus(request, id, "bloquear", backendUrl,
    async () => Response.json(item, { status: 201 }));
  assert.equal(response.status, 400);
});

test("aceita chunks vazios antes do JSON válido", async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array());
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    },
  });
  const response = await relayEmpresaStatus(streamRequest(body), id, "bloquear", backendUrl,
    async () => Response.json(item, { status: 201 }));
  assert.equal(response.status, 201);
});

test("detecta conteúdo mesmo com Content-Length zero ou ausente", async () => {
  for (const declaredLength of ["0", null]) {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(payload));
        controller.close();
      },
    });
    const request = streamRequest(body, declaredLength === null ? {} : { "Content-Length": declaredLength });
    assert.equal(request.headers.get("content-length"), declaredLength);
    assert.equal((await relayEmpresaStatus(request, id, "bloquear", backendUrl,
      async () => Response.json(item, { status: 201 }))).status, 201);
  }
});

test("aceita limites de 10 e 500 caracteres com corpo dentro do limite de bytes", async () => {
  for (const length of [10, 500]) {
    const justificativa = "😀".repeat(length);
    const response = await relayEmpresaStatus(browserRequest("bloquear", {
      body: JSON.stringify({ justificativa }),
    }), id, "bloquear", backendUrl, async (_input, init) => {
      assert.equal(init?.body, JSON.stringify({ justificativa }));
      return Response.json(item, { status: 201 });
    });
    assert.equal(response.status, 201);
  }
});

test("interrompe corpo acima do limite sem copiar ou decodificar o chunk excedente", async () => {
  let chunksProduced = 0;
  let canceled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      chunksProduced += 1;
      controller.enqueue(new Uint8Array(MAX_STATUS_BODY_BYTES + 1));
    },
    cancel() { canceled = true; },
  }, { highWaterMark: 0 });
  const response = await relayEmpresaStatus(streamRequest(body), id, "bloquear", backendUrl,
    async () => { throw Error("backend não deve receber requisição"); });
  assert.equal(response.status, 400);
  assert.equal(chunksProduced, 1);
  assert.equal(canceled, true);
});

test("encerra espera por stream lento e cancela a leitura", async () => {
  let canceled = false;
  const body = new ReadableStream<Uint8Array>({
    pull() {},
    cancel() { canceled = true; },
  }, { highWaterMark: 0 });
  const startedAt = Date.now();
  const response = await relayEmpresaStatus(streamRequest(body), id, "bloquear", backendUrl,
    async () => { throw Error("backend não deve receber requisição"); }, 20);
  assert.equal(response.status, 400);
  assert.equal(canceled, true);
  assert.ok(Date.now() - startedAt < 1000);
});

test("rejeita falha de leitura sem encaminhar a requisição", async () => {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) { controller.error(Error("falha interna do stream")); },
  }, { highWaterMark: 0 });
  const response = await relayEmpresaStatus(streamRequest(body), id, "bloquear", backendUrl,
    async () => { throw Error("backend não deve receber requisição"); });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { code: "INVALID_REQUEST" });
});

test("rejeita sessão ou origem inválida antes de ler o stream", async () => {
  let reads = 0;
  const body = () => new ReadableStream<Uint8Array>({ pull() { reads += 1; } }, { highWaterMark: 0 });
  const noSession = streamRequest(body(), { Cookie: "tema=claro" });
  assert.equal((await relayEmpresaStatus(noSession, id, "bloquear", backendUrl)).status, 401);
  const badOrigin = streamRequest(body(), { Origin: "http://evil.example" });
  assert.equal((await relayEmpresaStatus(badOrigin, id, "bloquear", backendUrl)).status, 403);
  const badId = streamRequest(body());
  assert.equal((await relayEmpresaStatus(badId, "invalid-id", "bloquear", backendUrl)).status, 400);
  assert.equal(reads, 0);
});

test("normaliza erros do backend e falhas de rede sem vazar detalhes", async () => {
  for (const [status, expected] of [[400, 400], [401, 401], [403, 403], [404, 404], [409, 409], [500, 503]] as const) {
    const response = await relayEmpresaStatus(browserRequest("bloquear"), id, "bloquear", backendUrl,
      async () => new Response("detalhe interno", { status }));
    assert.equal(response.status, expected);
    assert.equal(JSON.stringify(await response.json()).includes("detalhe interno"), false);
  }
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear"), id, "bloquear", backendUrl,
    async () => { throw Error("rede"); })).status, 503);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear"), id, "bloquear", undefined)).status, 503);
  assert.equal((await relayEmpresaStatus(browserRequest("bloquear"), id, "bloquear", backendUrl,
    async () => Response.json({ ...item, status: "ATIVA" }, { status: 201 }))).status, 503);
});
