import assert from "node:assert/strict";
import test from "node:test";
import { relayEmpresas } from "./empresas-relay.ts";

const token = "a".repeat(43);
const backendUrl = "http://127.0.0.1:3333";

function browserRequest(query = "") {
  return new Request(`http://localhost:3000/api/super-admin/empresas${query}`, {
    headers: { Cookie: `korus_session=${token}; tema=claro` },
  });
}

test("encaminha somente GET administrativo e cookie opaco, sem expor Set-Cookie", async () => {
  const backendRequest: typeof fetch = async (input, init) => {
    assert.equal(String(input), `${backendUrl}/super-admin/empresas?busca=Loja&status=BLOQUEADA&pagina=2&limite=10`);
    assert.equal(init?.method, "GET");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Cookie"), `korus_session=${token}`);
    return Response.json({ itens: [], total: 0, pagina: 2, limite: 10 }, { headers: { "Set-Cookie": "segredo=nao-repassar" } });
  };
  const response = await relayEmpresas(browserRequest("?busca=Loja&status=BLOQUEADA&pagina=2&limite=10"), backendUrl, backendRequest);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { itens: [], total: 0, pagina: 2, limite: 10 });
});

test("rejeita parâmetros arbitrários, duplicados e paginação inválida", async () => {
  const never: typeof fetch = async () => { throw Error("backend não deve receber requisição"); };
  for (const query of ["?url=http://outro", "?status=OUTRO", "?pagina=0", "?limite=101", "?busca=a&busca=b"]) {
    assert.equal((await relayEmpresas(browserRequest(query), backendUrl, never)).status, 400);
  }
});

test("401 local ou do backend, 403 e falhas recebem resposta segura", async () => {
  const missing = new Request("http://localhost:3000/api/super-admin/empresas");
  assert.equal((await relayEmpresas(missing, backendUrl)).status, 401);
  for (const status of [401, 403, 400, 500]) {
    const response = await relayEmpresas(browserRequest(), backendUrl, async () => new Response("interno", { status }));
    assert.equal(response.status, status === 500 ? 503 : status);
    assert.equal(JSON.stringify(await response.json()).includes("interno"), false);
  }
  assert.equal((await relayEmpresas(browserRequest(), backendUrl, async () => { throw Error("rede"); })).status, 503);
  assert.equal((await relayEmpresas(browserRequest(), undefined)).status, 503);
});
