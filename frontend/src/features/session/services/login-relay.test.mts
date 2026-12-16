import assert from "node:assert/strict";
import test from "node:test";
import { relayLogin as actualRelayLogin } from "./login-relay.ts";

const proxySecret = "ab".repeat(32);
const env = { BFF_PROXY_SECRET: proxySecret, BFF_IP_SOURCE: "local-proxy", NODE_ENV: "test" };
const relayLogin: typeof actualRelayLogin = (request, url, fetcher, timeout) => actualRelayLogin(request, url, fetcher, timeout, env);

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
    headers: { "Content-Type": "application/json", Origin: origin, "X-Korus-Local-Ip": "192.0.2.1", "X-Korus-Local-Secret": proxySecret },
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

test("relay preserva 429/503, envelope neutro e prazo sem repassar erros, cookies ou segredos", async () => {
  for (const status of [429, 503]) {
    let calls = 0;
    const result = await relayLogin(frontendRequest(), backendUrl, async () => {
      calls++;
      return Response.json({ requestId: "request-1", message: "SQL segredo", email: "interno@test" }, {
        status, headers: { "Retry-After": status === 429 ? "301" : "30", "Cache-Control": "no-store", "Set-Cookie": cookie, "X-Korus-Bff-Secret": proxySecret },
      });
    });
    assert.equal(result.status, status);
    assert.equal(result.headers.get("retry-after"), status === 429 ? "301" : "30");
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.equal(result.headers.get("set-cookie"), null);
    assert.equal(result.headers.get("x-korus-bff-secret"), null);
    const body = await result.json();
    assert.equal(body.requestId, "request-1"); assert.equal(body.statusCode, status);
    assert.equal(body.message, status === 429 ? "Muitas tentativas de acesso. Tente novamente mais tarde." : "Autenticação temporariamente indisponível. Tente novamente mais tarde.");
    assert.doesNotMatch(JSON.stringify(body), /SQL|interno@test/); assert.equal(calls, 1);
  }
});

test("constrói só os cabeçalhos autorizados; ignora cabeçalhos BFF enviados pelo navegador", async () => {
  const request = frontendRequest();
  request.headers.set("X-Korus-Client-Ip", "203.0.113.9");
  request.headers.set("X-Korus-Bff-Secret", "atacante");
  request.headers.set("X-Real-Ip", "203.0.113.8");
  request.headers.set("X-Forwarded-For", "203.0.113.7");
  request.headers.set("Cookie", "qualquer=segredo");
  const result = await relayLogin(request, backendUrl, async (_, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("x-korus-client-ip"), "192.0.2.1");
    assert.equal(headers.get("x-korus-bff-secret"), proxySecret);
    assert.equal(headers.get("x-korus-bff"), "1");
    assert.equal([...headers].length, 5);
    return Response.json(identity, { headers: { "Set-Cookie": cookie } });
  });
  assert.equal(result.status, 200);
  assert.doesNotMatch(await result.text(), new RegExp(proxySecret));
});

test("falha fechada sem origem confiável; só fonte Vercel explicitamente validada é aceita em produção", async () => {
  const call: typeof fetch = async () => { throw new Error("não deve chamar"); };
  for (const environment of [ {}, { ...env, BFF_PROXY_SECRET: "inválido" }, { ...env, NODE_ENV: "production" }, { ...env, BFF_IP_SOURCE: "vercel", VERCEL: "1" } ]) {
    const result = await actualRelayLogin(frontendRequest(), "https://api.test", call, 5000, environment);
    assert.equal(result.status, 503); assert.equal(result.headers.get("retry-after"), "30");
  }
  const environment = { ...env, NODE_ENV: "production", BFF_IP_SOURCE: "vercel", VERCEL: "1", BFF_IP_TOPOLOGY_VERIFIED: "true" };
  const request = frontendRequest(); request.headers.set("X-Forwarded-For", "0:0:0:0:0:ffff:c000:201");
  let calls = 0;
  const result = await actualRelayLogin(request, "https://api.test", async (_, init) => {
    calls++; assert.equal(new Headers(init?.headers).get("x-korus-client-ip"), "192.0.2.1");
    return new Response(null, { status: 401 });
  }, 5000, environment);
  assert.equal(result.status, 401); assert.equal(calls, 1);
  for (const value of ["192.0.2.1, 192.0.2.2", "192.0.2.1:80", "bad", "fe80::1%eth0"]) {
    request.headers.set("X-Forwarded-For", value);
    assert.equal((await actualRelayLogin(request, "https://api.test", call, 5000, environment)).status, 503);
  }
});

test("prazo inválido de 429 é descartado sem retentativa automática", async () => {
  for (const value of ["0", "-1", "1.5", "99999999", "Wed, 01 Jan 2030 00:00:00 GMT"]) {
    const result = await relayLogin(frontendRequest(), backendUrl, async () => new Response(null, { status: 429, headers: { "Retry-After": value } }));
    assert.equal(result.status, 429); assert.equal(result.headers.get("retry-after"), null);
  }
});

test("503 legítimo do ingresso preserva prazo autorizado sem substituir por trinta segundos", async () => {
  const result = await relayLogin(frontendRequest(), backendUrl, async () => new Response(null, { status: 503, headers: { "Retry-After": "600" } }));
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("Retry-After"), "600");
});

test("503 classificado pelo backend mantém os trinta segundos do limitador", async () => {
  const result = await relayLogin(frontendRequest(), backendUrl, async () => Response.json({
    statusCode: 503, code: "INTERNAL", requestId: "limiter-1",
    message: "Autenticação temporariamente indisponível. Tente novamente mais tarde.",
  }, { status: 503, headers: { "Retry-After": "30" } }));
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("Retry-After"), "30");
  assert.equal((await result.json()).requestId, "limiter-1");
});

test("origem confiável indisponível retorna 503 com trinta segundos sem acessar upstream", async () => {
  let calls = 0;
  const result = await actualRelayLogin(frontendRequest(), backendUrl, async () => {
    calls++; throw new Error("não deve chamar");
  }, 5000, { ...env, BFF_IP_SOURCE: "" });
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("Retry-After"), "30");
  assert.equal(calls, 0);
});

test("falha de transporte não inventa prazo nem repete a chamada", async () => {
  let calls = 0;
  const result = await relayLogin(frontendRequest(), backendUrl, async () => {
    calls++; throw new Error("detalhe privado de rede");
  });
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("Retry-After"), null);
  assert.equal(result.headers.get("Cache-Control"), "no-store");
  assert.doesNotMatch(await result.text(), /detalhe privado/);
  assert.equal(calls, 1);
});

test("timeout não inventa prazo nem repete a chamada", async () => {
  let calls = 0;
  const result = await relayLogin(frontendRequest(), backendUrl, async (_, init) => {
    calls++;
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });
  }, 5);
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("Retry-After"), null);
  assert.equal(calls, 1);
});

test("503 upstream sem prazo válido e falha de configuração genérica não inventam prazo", async () => {
  for (const raw of [undefined, "0", "-1", "1.5", "99999999", "inválido"]) {
    const result = await relayLogin(frontendRequest(), backendUrl, async () => new Response(null, {
      status: 503, headers: raw === undefined ? {} : { "Retry-After": raw },
    }));
    assert.equal(result.status, 503);
    assert.equal(result.headers.get("Retry-After"), null);
  }
  assert.equal((await relayLogin(frontendRequest(), undefined)).headers.get("Retry-After"), null);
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
    assert.equal(result.headers.get("Retry-After"), null);
  }
});

test("desenvolvimento local isolado com LOGIN_RATE_LIMIT_ENABLED=false funciona sem proxy externo, sem segredos e sem inventar IP", async () => {
  const localEnv = {
    NODE_ENV: "development",
    LOGIN_RATE_LIMIT_ENABLED: "false",
    AUTH_TRUSTED_ORIGINS: frontendOrigin,
    KORUS_BACKEND_URL: backendUrl,
    KORUS_PUBLIC_BACKEND_URL: backendUrl,
    AUTH_COOKIE_SECURE: "false",
    BFF_PROXY_SECRET: "",
    BFF_IP_SOURCE: "",
    BFF_IP_TOPOLOGY_VERIFIED: "false",
  };
  const directBrowserRequest = new Request(`${frontendOrigin}/api/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: frontendOrigin,
      "X-Forwarded-For": "203.0.113.55",
      "X-Real-Ip": "203.0.113.56",
      "X-Korus-Client-Ip": "203.0.113.57",
      Cookie: "qualquer=valor",
    },
    body: payload,
  });

  const response = await actualRelayLogin(
    directBrowserRequest,
    backendUrl,
    async (input, init) => {
      assert.equal(String(input), `${backendUrl}/auth/login`);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("origin"), frontendOrigin);
      assert.equal(headers.get("content-type"), "application/json");
      assert.equal(headers.get("x-korus-bff"), null);
      assert.equal(headers.get("x-korus-bff-secret"), null);
      assert.equal(headers.get("x-korus-client-ip"), null);
      assert.equal(headers.get("x-forwarded-for"), null);
      assert.equal(headers.get("cookie"), null);
      assert.equal([...headers].length, 2);
      return Response.json(identity, { headers: { "Set-Cookie": cookie } });
    },
    5000,
    localEnv,
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Set-Cookie"), cookie);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), identity);
});

test("rejeita LOGIN_RATE_LIMIT_ENABLED inválida ou false fora de desenvolvimento local isolado sem depender apenas de NODE_ENV", async () => {
  const baseLocalEnv = {
    NODE_ENV: "development",
    LOGIN_RATE_LIMIT_ENABLED: "false",
    AUTH_TRUSTED_ORIGINS: frontendOrigin,
    KORUS_BACKEND_URL: backendUrl,
    KORUS_PUBLIC_BACKEND_URL: backendUrl,
    AUTH_COOKIE_SECURE: "false",
  };
  const directRequest = () =>
    new Request(`${frontendOrigin}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: frontendOrigin },
      body: payload,
    });
  const neverCall: typeof fetch = async () => {
    throw new Error("não deve chamar upstream");
  };

  for (const [overrideEnv, urlOverride, reqOverride] of [
    [{ ...baseLocalEnv, LOGIN_RATE_LIMIT_ENABLED: "" }, backendUrl, undefined],
    [{ ...baseLocalEnv, LOGIN_RATE_LIMIT_ENABLED: "0" }, backendUrl, undefined],
    [{ ...baseLocalEnv, LOGIN_RATE_LIMIT_ENABLED: "no" }, backendUrl, undefined],
    [{ ...baseLocalEnv, NODE_ENV: "production" }, "https://api.korus.test", undefined],
    [{ ...baseLocalEnv, NODE_ENV: "staging" }, backendUrl, undefined],
    [{ ...baseLocalEnv, NODE_ENV: "homologation" }, backendUrl, undefined],
    [{ ...baseLocalEnv, VERCEL: "1" }, backendUrl, undefined],
    [{ ...baseLocalEnv, VERCEL_ENV: "preview" }, backendUrl, undefined],
    [{ ...baseLocalEnv, AWS_EXECUTION_ENV: "AWS_ECS_EC2" }, backendUrl, undefined],
    [{ ...baseLocalEnv, KUBERNETES_SERVICE_HOST: "10.0.0.1" }, backendUrl, undefined],
    [{ ...baseLocalEnv, BFF_IP_SOURCE: "vercel" }, backendUrl, undefined],
    [{ ...baseLocalEnv, BFF_IP_SOURCE: "local-proxy" }, backendUrl, undefined],
    [{ ...baseLocalEnv, BFF_IP_TOPOLOGY_VERIFIED: "true" }, backendUrl, undefined],
    [{ ...baseLocalEnv, AUTH_TRUSTED_PROXIES: "127.0.0.1" }, backendUrl, undefined],
    [{ ...baseLocalEnv, AUTH_COOKIE_SECURE: "true" }, backendUrl, undefined],
    [{ ...baseLocalEnv, AUTH_TRUSTED_ORIGINS: "" }, backendUrl, undefined],
    [{ ...baseLocalEnv, AUTH_TRUSTED_ORIGINS: "https://app.korus.test" }, backendUrl, undefined],
    [{ ...baseLocalEnv, AUTH_TRUSTED_ORIGINS: "http://192.168.1.25:3000" }, backendUrl, undefined],
    [baseLocalEnv, "https://api.korus.test", undefined],
    [baseLocalEnv, "http://192.168.1.25:3333", undefined],
    [{ ...baseLocalEnv, KORUS_PUBLIC_BACKEND_URL: "https://api.korus.test" }, backendUrl, undefined],
    [
      baseLocalEnv,
      backendUrl,
      new Request("https://app.korus.test/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://app.korus.test" },
        body: payload,
      }),
    ],
  ] as const) {
    const result = await actualRelayLogin(
      reqOverride ?? directRequest(),
      urlOverride,
      neverCall,
      5000,
      overrideEnv,
    );
    assert.equal(result.status, 503);
    assert.equal(result.headers.get("Retry-After"), "30");
  }
});

test("navegador nunca desativa a proteção por parâmetros HTTP, cabeçalhos ou cookies", async () => {
  const maliciousRequest = new Request(
    `${frontendOrigin}/api/auth/login?LOGIN_RATE_LIMIT_ENABLED=false`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: frontendOrigin,
        "LOGIN_RATE_LIMIT_ENABLED": "false",
        "X-Login-Rate-Limit-Enabled": "false",
        "X-Forwarded-For": "127.0.0.1",
        Cookie: "LOGIN_RATE_LIMIT_ENABLED=false",
      },
      body: payload,
    },
  );
  let called = false;
  const result = await actualRelayLogin(
    maliciousRequest,
    backendUrl,
    async () => {
      called = true;
      throw new Error("não deve chamar upstream sem origem confiável");
    },
    5000,
    { NODE_ENV: "development", AUTH_TRUSTED_ORIGINS: frontendOrigin },
  );
  assert.equal(result.status, 503);
  assert.equal(result.headers.get("Retry-After"), "30");
  assert.equal(called, false);
});
