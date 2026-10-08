import assert from "node:assert/strict";
import test from "node:test";
import { logout, LogoutError, LOGOUT_TIMEOUT_MS } from "./logout-service.ts";

test("distingue logout confirmado de sessão já inválida", async () => {
  for (const [status, expected] of [
    [204, { status: "logged-out" }],
    [401, { status: "session-invalid" }],
  ] as const) {
    const request: typeof fetch = async (input, init) => {
      assert.equal(input, "/api/auth/logout");
      assert.equal(init?.method, "POST");
      assert.equal(init?.cache, "no-store");
      assert.equal(init?.credentials, "same-origin");
      return new Response(null, { status });
    };
    assert.deepEqual(await logout(request), expected);
  }
});

test("falha de infraestrutura não é tratada como logout", async () => {
  for (const request of [
    (async () => new Response(null, { status: 503 })) as typeof fetch,
    (async () => { throw new Error("rede"); }) as typeof fetch,
  ]) {
    await assert.rejects(logout(request), LogoutError);
  }
});

test("aplica timeout sem expor a sessão ao JavaScript", async () => {
  assert.equal(LOGOUT_TIMEOUT_MS, 5_000);
  let signal: AbortSignal | undefined;
  const hanging: typeof fetch = async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal?.reason), { once: true });
    });
  };
  await assert.rejects(logout(hanging, 10), LogoutError);
  assert.equal(signal?.aborted, true);
});
