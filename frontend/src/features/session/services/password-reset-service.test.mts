import assert from "node:assert/strict";
import test from "node:test";
import {
  requestPasswordReset,
  resetPassword,
  PasswordResetError,
} from "./password-reset-service.ts";

test("recuperação pública envia JSON sem cookie, cache ou segredo na URL", async (t) => {
  const previous = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = previous;
  });
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://api.example.test/auth/recuperacao");
    assert.equal(options?.credentials, "omit");
    assert.equal(options?.cache, "no-store");
    assert.deepEqual(JSON.parse(String(options?.body)), {
      email: "pessoa@empresa.test",
    });
    return new Response(JSON.stringify({ estado: "RECEBIDO" }), {
      status: 202,
    });
  };
  await requestPasswordReset("pessoa@empresa.test", "https://api.example.test");
});

test("redefinição transporta token somente no corpo e exige contrato de sucesso", async (t) => {
  const previous = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = previous;
  });
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://api.example.test/auth/redefinicao");
    assert.deepEqual(JSON.parse(String(options?.body)), {
      token: "a".repeat(43),
      senha: "Senha123",
    });
    return new Response(JSON.stringify({ estado: "REDEFINIDA" }), {
      status: 200,
    });
  };
  await resetPassword("a".repeat(43), "Senha123", "https://api.example.test");
});

test("classifica link inválido, limite, indisponibilidade e corpo inesperado sem expor resposta", async (t) => {
  const previous = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = previous;
  });
  for (const [status, kind] of [
    [400, "invalid"],
    [429, "rate-limited"],
    [503, "unavailable"],
    [200, "unavailable"],
  ] as const) {
    globalThis.fetch = async () =>
      new Response("segredo do servidor", { status });
    await assert.rejects(
      resetPassword("a".repeat(43), "Senha123", "https://api.example.test"),
      (error) =>
        error instanceof PasswordResetError &&
        error.kind === kind &&
        !error.message.includes("segredo"),
    );
  }
});
