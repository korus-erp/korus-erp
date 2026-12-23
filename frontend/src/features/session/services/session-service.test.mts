import assert from "node:assert/strict";
import test from "node:test";
import { consultSession, resolveBackendBaseUrl, SESSION_TIMEOUT_MS } from "./session-service.ts";

const backendUrl = "http://127.0.0.1:3333";
const cookie = "a".repeat(43);
const identity = { usuarioId: "usuario-1", perfil: "SUPER_ADMIN", empresaId: null, filialId: null };

test("exige HTTPS no backend de produção e aceita HTTP local em desenvolvimento", () => {
  assert.equal(resolveBackendBaseUrl(backendUrl, "production"), undefined);
  assert.equal(resolveBackendBaseUrl("https://api.example.test", "production")?.origin, "https://api.example.test");
  assert.equal(resolveBackendBaseUrl(backendUrl, "development")?.origin, backendUrl);
});

test("consulta a sessão real pelo cookie recebido no SSR, sem cache", async () => {
  let calls = 0;
  const request: typeof fetch = async (input, init) => {
    calls++;
    assert.equal(String(input), `${backendUrl}/auth/session`);
    assert.equal(init?.method, "GET");
    assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).get("Cookie"), `korus_session=${cookie}`);
    assert.equal(new Headers(init?.headers).get("Origin"), null);
    return Response.json(identity);
  };
  assert.deepEqual(await consultSession(cookie, backendUrl, request), {
    status: "authenticated", identity,
  });
  assert.equal(calls, 1);
});

test("cookie ausente ou malformado não autentica e não chama o backend", async () => {
  const request: typeof fetch = async () => { throw Error("chamada inesperada"); };
  assert.deepEqual(await consultSession(undefined, backendUrl, request), { status: "unauthenticated" });
  assert.deepEqual(await consultSession("invalido;outro=valor", backendUrl, request), { status: "unauthenticated" });
});

test("401 significa sessão inválida ou expirada; 403 preserva acesso negado", async () => {
  for (const [status, expected] of [[401, "unauthenticated"], [403, "forbidden"]] as const) {
    const request: typeof fetch = async () => new Response(null, { status });
    assert.deepEqual(await consultSession(cookie, backendUrl, request), { status: expected });
  }
});

test("backend indisponível ou resposta inesperada não vira logout", async () => {
  const unavailable: typeof fetch = async () => { throw Error("rede indisponível"); };
  const serverError: typeof fetch = async () => new Response(null, { status: 503 });
  const badBody: typeof fetch = async () => Response.json({ perfil: "SUPER_ADMIN" });
  for (const request of [unavailable, serverError, badBody]) {
    assert.deepEqual(await consultSession(cookie, backendUrl, request), { status: "unavailable" });
  }
  assert.deepEqual(await consultSession(cookie, undefined, unavailable), { status: "unavailable" });
});

test("interrompe GET /auth/session após timeout e classifica como indisponível", async () => {
  assert.equal(SESSION_TIMEOUT_MS, 5_000);
  let signal: AbortSignal | undefined;
  const hangingRequest: typeof fetch = async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal?.reason), { once: true });
    });
  };
  const result = await consultSession(cookie, backendUrl, hangingRequest, 10);
  assert.deepEqual(result, { status: "unavailable" });
  assert.equal(signal?.aborted, true);
  assert.equal(signal?.reason?.name, "TimeoutError");
});
