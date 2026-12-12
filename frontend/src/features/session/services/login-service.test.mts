import assert from "node:assert/strict";
import test from "node:test";
import { login, LoginError, LOGIN_TIMEOUT_MS } from "./login-service.ts";

const identity = {
  usuarioId: "usuario-1",
  perfil: "SUPER_ADMIN" as const,
  empresaId: null,
  filialId: null,
};

test("interpreta 429 com prazo válido e mantém 503 como indisponibilidade, sem retry", async () => {
  for (const raw of ["300", "0", "-1", "1.1", "99999999", "data inválida"]) {
    let calls = 0;
    await assert.rejects(login({ email: "x@y", senha: "qualquer" }, async () => {
      calls++; return new Response(null, { status: 429, headers: { "Retry-After": raw } });
    }), error => error instanceof LoginError && error.kind === "rate-limited" && error.retryAfter === (raw === "300" ? 300 : undefined));
    assert.equal(calls, 1);
  }
  await assert.rejects(login({ email: "x@y", senha: "qualquer" }, async () => new Response(null, { status: 503 })), error => error instanceof LoginError && error.kind === "unavailable");
});

test("envia somente o contrato real de login ao relay same-origin", async () => {
  const request: typeof fetch = async (input, init) => {
    assert.equal(input, "/api/auth/login");
    assert.equal(init?.method, "POST");
    assert.equal(init?.credentials, "same-origin");
    assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).get("Content-Type"), "application/json");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      email: "pessoa@empresa.com",
      senha: "segredo",
    });
    return Response.json(identity);
  };

  assert.deepEqual(
    await login({ email: "pessoa@empresa.com", senha: "segredo" }, request),
    identity,
  );
});

test("mantém credenciais inválidas indistinguíveis e demais falhas seguras", async () => {
  const invalid: typeof fetch = async () => new Response(null, { status: 401 });
  const malformed: typeof fetch = async () => Response.json({ token: "não aceitar" });
  const unavailable: typeof fetch = async () => { throw new Error("rede"); };

  await assert.rejects(
    login({ email: "x@y", senha: "qualquer" }, invalid),
    (error) => error instanceof LoginError && error.kind === "invalid-credentials",
  );
  for (const request of [malformed, unavailable]) {
    await assert.rejects(
      login({ email: "x@y", senha: "qualquer" }, request),
      (error) => error instanceof LoginError && error.kind === "unavailable",
    );
  }
});

test("aplica timeout à requisição de login", async () => {
  assert.equal(LOGIN_TIMEOUT_MS, 5_000);
  let signal: AbortSignal | undefined;
  const hanging: typeof fetch = async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal?.reason), { once: true });
    });
  };

  await assert.rejects(
    login({ email: "x@y", senha: "qualquer" }, hanging, 10),
    (error) => error instanceof LoginError && error.kind === "unavailable",
  );
  assert.equal(signal?.aborted, true);
});
