import assert from "node:assert/strict";
import test from "node:test";
import { relayLogin } from "./login-relay.ts";

const frontendOrigin = "http://localhost:3000";
const backendUrl = "http://127.0.0.1:3333";
const payload = JSON.stringify({ email: "pessoa@empresa.com", senha: "segredo" });
const identity = {
  usuarioId: "usuario-1",
  perfil: "SUPER_ADMIN",
  empresaId: null,
  filialId: null,
};
const cookie = `korus_session=${"a".repeat(43)}; Path=/; HttpOnly; SameSite=Lax`;

function frontendRequest(origin = frontendOrigin) {
  return new Request(`${frontendOrigin}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: payload,
  });
}

test("encaminha origem e payload ao backend e devolve o cookie protegido no host do frontend", async () => {
  const backendRequest: typeof fetch = async (input, init) => {
    assert.equal(String(input), `${backendUrl}/auth/login`);
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Origin"), frontendOrigin);
    assert.equal(init?.body, payload);
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    return Response.json(identity, { headers: { "Set-Cookie": cookie } });
  };

  const response = await relayLogin(frontendRequest(), backendUrl, backendRequest);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Set-Cookie"), cookie);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), identity);
});

test("rejeita origem cruzada sem chamar o backend", async () => {
  let called = false;
  const backendRequest: typeof fetch = async () => {
    called = true;
    throw new Error("não deveria chamar");
  };
  const response = await relayLogin(
    frontendRequest("https://malicioso.example"),
    backendUrl,
    backendRequest,
  );
  assert.equal(response.status, 403);
  assert.equal(called, false);
});

test("não repassa detalhes do backend em falhas de credencial", async () => {
  const backendRequest: typeof fetch = async () => Response.json(
    { message: "detalhe interno", token: "segredo" },
    { status: 401 },
  );
  const response = await relayLogin(frontendRequest(), backendUrl, backendRequest);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { code: "INVALID_CREDENTIALS" });
});

test("recusa sucesso sem identidade válida ou cookie protegido", async () => {
  for (const response of [
    Response.json({ perfil: "SUPER_ADMIN" }, { headers: { "Set-Cookie": cookie } }),
    Response.json(identity),
    Response.json(identity, {
      headers: { "Set-Cookie": `korus_session=${"a".repeat(43)}; Path=/` },
    }),
  ]) {
    const backendRequest: typeof fetch = async () => response;
    const result = await relayLogin(frontendRequest(), backendUrl, backendRequest);
    assert.equal(result.status, 503);
  }
});
