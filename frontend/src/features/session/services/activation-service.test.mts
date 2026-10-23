import assert from "node:assert/strict";
import test from "node:test";
import {
  activateAccount,
  validateActivationInvite,
  ActivationError,
} from "./activation-service.ts";

const backend = "http://127.0.0.1:3333";
const input = { token: "a".repeat(43), senha: "senha-teste-123" };

test("consulta convite antes da senha usando POST direto sem token na URL", async () => {
  await validateActivationInvite(input.token, backend, async (url, options) => {
    assert.equal(String(url), `${backend}/auth/ativacao/validar`);
    assert.deepEqual(JSON.parse(String(options?.body)), { token: input.token });
    assert.equal(options?.credentials, "omit");
    assert.equal(options?.cache, "no-store");
    return Response.json({ estado: "VALIDO" });
  });
});

test("consulta diferencia convite indisponível, limite e falha de rede sem tratar falhas como válido", async () => {
  for (const [status, kind] of [
    [400, "invalid-invite"],
    [429, "rate-limited"],
    [503, "unavailable"],
  ] as const) {
    await assert.rejects(
      validateActivationInvite(
        input.token,
        backend,
        async () => new Response(null, { status }),
      ),
      (error) => error instanceof ActivationError && error.kind === kind,
    );
  }
  await assert.rejects(
    validateActivationInvite(input.token, backend, async () =>
      Response.json({ estado: "ATIVA" }),
    ),
    (error) => error instanceof ActivationError && error.kind === "unavailable",
  );
  await assert.rejects(
    validateActivationInvite(input.token, backend, async () => {
      throw new Error("rede");
    }),
    (error) => error instanceof ActivationError && error.kind === "unavailable",
  );
});

test("ativação chama a API diretamente com o token somente no corpo, sem cookies ou proxy de IP", async () => {
  await activateAccount(
    input.token,
    input.senha,
    backend,
    async (url, options) => {
      assert.equal(String(url), `${backend}/auth/ativacao`);
      assert.equal(new URL(String(url)).search, "");
      assert.equal(new URL(String(url)).hash, "");
      assert.deepEqual(JSON.parse(String(options?.body)), input);
      assert.equal(options?.credentials, "omit");
      assert.equal(options?.cache, "no-store");
      assert.equal(new Headers(options?.headers).get("X-Forwarded-For"), null);
      assert.ok(options?.signal);
      return Response.json({ estado: "ATIVA" });
    },
  );
});

test("distingue convite inválido e limite sem expor corpo, senha ou token em erros", async () => {
  for (const [status, kind] of [
    [400, "invalid-invite"],
    [429, "rate-limited"],
    [503, "unavailable"],
  ] as const) {
    await assert.rejects(
      activateAccount(input.token, input.senha, backend, async () =>
        Response.json(
          { token: input.token, senha: input.senha, message: "interno" },
          { status },
        ),
      ),
      (error) =>
        error instanceof ActivationError &&
        error.kind === kind &&
        !error.message.includes(input.token) &&
        !error.message.includes(input.senha),
    );
  }
});

test("sucesso exige estado ATIVA; indisponibilidade de rede ou resposta inválida não confirma ativação", async () => {
  for (const request of [
    async () => Response.json({ estado: "PENDENTE" }),
    async () => {
      throw new Error("rede");
    },
    async () => new Response("nao-json"),
  ]) {
    await assert.rejects(
      activateAccount(input.token, input.senha, backend, request),
      (error) =>
        error instanceof ActivationError && error.kind === "unavailable",
    );
  }
});

test("URL de API ausente, com credenciais ou inválida não recebe segredos", async () => {
  let called = false;
  for (const url of [
    undefined,
    "ftp://example.test",
    "https://user:secret@example.test",
    "https://example.test/path",
    "invalid",
  ]) {
    await assert.rejects(
      activateAccount(input.token, input.senha, url, async () => {
        called = true;
        return Response.json({ estado: "ATIVA" });
      }),
      (error) =>
        error instanceof ActivationError && error.kind === "unavailable",
    );
  }
  assert.equal(called, false);
});
