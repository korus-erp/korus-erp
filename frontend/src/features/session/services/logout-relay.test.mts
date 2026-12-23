import assert from "node:assert/strict";
import test from "node:test";
import { relayLogout } from "./logout-relay.ts";

const frontendOrigin = "http://localhost:3000";
const backendUrl = "http://127.0.0.1:3333";
const token = "a".repeat(43);
const clearedCookie =
  "korus_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax";

function frontendRequest({
  cookie = `korus_session=${token}`,
  origin = frontendOrigin,
}: { cookie?: string; origin?: string } = {}) {
  return new Request(`${frontendOrigin}/api/auth/logout`, {
    method: "POST",
    headers: { Cookie: cookie, Origin: origin },
  });
}

test("204 confirma logout e propaga a limpeza protegida do backend", async () => {
  const backendRequest: typeof fetch = async (input, init) => {
    assert.equal(String(input), `${backendUrl}/auth/logout`);
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Cookie"), `korus_session=${token}`);
    assert.equal(new Headers(init?.headers).get("Origin"), frontendOrigin);
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    return new Response(null, {
      status: 204,
      headers: { "Set-Cookie": clearedCookie },
    });
  };

  const response = await relayLogout(frontendRequest(), backendUrl, backendRequest);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Set-Cookie"), clearedCookie);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("logout em HTTPS exige que a limpeza recebida tenha o atributo Secure", async () => {
  const origin = "https://app.example.test";
  const request = new Request(`${origin}/api/auth/logout`, {
    method: "POST",
    headers: { Cookie: `korus_session=${token}`, Origin: origin },
  });
  for (const secure of [false, true]) {
    const response = await relayLogout(request, "https://api.example.test", async () =>
      new Response(null, { status: 204, headers: {
        "Set-Cookie": secure ? clearedCookie + "; Secure" : clearedCookie,
      } }),
    );
    assert.equal(response.status, secure ? 204 : 503);
    assert.equal(response.headers.get("Set-Cookie"), secure ? clearedCookie + "; Secure" : null);
  }
});

test("401 distingue sessão já revogada ou expirada e ainda limpa o cookie", async () => {
  const backendRequest: typeof fetch = async () => Response.json(
    { message: "Sessão inválida ou expirada." },
    { status: 401, headers: { "Set-Cookie": clearedCookie } },
  );
  const response = await relayLogout(frontendRequest(), backendUrl, backendRequest);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Set-Cookie"), clearedCookie);
  assert.deepEqual(await response.json(), { code: "SESSION_INVALID" });
});

test("falha de conexão não confirma logout nem remove o cookie", async () => {
  const backendRequest: typeof fetch = async () => {
    throw new Error("backend indisponível");
  };
  const response = await relayLogout(frontendRequest(), backendUrl, backendRequest);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.deepEqual(await response.json(), { code: "SERVICE_UNAVAILABLE" });
});

test("cookie ausente ou inválido não chama o backend e é removido localmente", async () => {
  for (const cookie of ["", "korus_session=inválido"]) {
    let called = false;
    const backendRequest: typeof fetch = async () => {
      called = true;
      throw new Error("não deveria chamar");
    };
    const response = await relayLogout(
      frontendRequest({ cookie }),
      backendUrl,
      backendRequest,
    );
    assert.equal(response.status, 401);
    assert.equal(called, false);
    assert.match(response.headers.get("Set-Cookie") ?? "", /^korus_session=;/);
    assert.deepEqual(await response.json(), { code: "SESSION_INVALID" });
  }
});

test("origem cruzada é rejeitada antes de ler ou encaminhar a sessão", async () => {
  let called = false;
  const backendRequest: typeof fetch = async () => {
    called = true;
    throw new Error("não deveria chamar");
  };
  const response = await relayLogout(
    frontendRequest({ origin: "https://malicioso.example" }),
    backendUrl,
    backendRequest,
  );
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(called, false);
});

test("resposta sem limpeza protegida não é apresentada como logout confirmado", async () => {
  const backendRequest: typeof fetch = async () => new Response(null, { status: 204 });
  const response = await relayLogout(frontendRequest(), backendUrl, backendRequest);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Set-Cookie"), null);
});
