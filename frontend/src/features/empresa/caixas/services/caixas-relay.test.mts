import assert from "node:assert/strict";
import test from "node:test";
import { relayCaixas } from "./caixas-relay.ts";

const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const caixa = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const chave = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const base = "http://127.0.0.1:3333";
const origem = "http://localhost:3000";
const cookie = "korus_session=" + "a".repeat(43);
const admin = { usuarioId: chave, empresaId: empresa, filialId: null, filiaisAtivas: [{ id: filial, nome: "Centro" }], perfil: "ADMINISTRADOR" };
const oper = { ...admin, filialId: filial, perfil: "OPERACIONAL" };
const payload = { chaveIdempotencia: chave, valor: "120.00", motivo: "Recolhimento" };
const request = (method: string, query: string, origin = origem) => new Request(`${origem}/api/empresa/caixas?${query}`, {
  method, headers: { cookie, origin, "content-type": "application/json" },
  ...(method === "POST" ? { body: JSON.stringify(payload) } : {}),
});

test("restringe histórico, detalhe e sangria à sessão autorizada", async () => {
  let chamadas = 0;
  const backend: typeof fetch = async () => { chamadas++; return Response.json(oper); };
  for (const [method, query, path] of [
    ["GET", `filialId=${filial}&estado=FECHADO&pagina=1`, []],
    ["GET", `filialId=${filial}`, [caixa]],
    ["POST", `filialId=${filial}`, [caixa, "sangrias"]],
    ["POST", `filialId=${filial}`, [caixa, "fechamento"]],
  ] as const) {
    assert.equal((await relayCaixas(request(method, query), base, path, backend)).status, 403);
  }
  const adminBackend: typeof fetch = async () => Response.json(admin);
  assert.equal((await relayCaixas(request("GET", `filialId=${caixa}&pagina=1`), base, [], adminBackend)).status, 403);
  assert.equal(chamadas, 4);
});

test("encaminha o fechamento ao caixa da filial autorizada com as quatro contagens", async () => {
  const body = { chaveIdempotencia: chave, contagens: {
    DINHEIRO: "40.00", PIX: "0.00", CARTAO_DEBITO: "0.00", CARTAO_CREDITO: "0.00",
  } };
  const input = new Request(`${origem}/api/empresa/caixas/${caixa}/fechamento?filialId=${filial}`, {
    method: "POST", headers: { cookie, origin: origem, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const fechamento = { fechadoEm: "2026-12-10T22:00:00.000Z", contagens: {
    DINHEIRO: { esperado: "44.00", contado: "40.00", diferenca: "-4.00" },
  } };
  const backend: typeof fetch = async (url, init) => {
    if (String(url) === base + "/auth/session") return Response.json(admin);
    assert.equal(String(url), `${base}/empresas/${empresa}/filiais/${filial}/caixas/${caixa}/fechamento`);
    assert.equal(new Headers(init?.headers).get("Cookie"), cookie);
    assert.equal(new Headers(init?.headers).get("Origin"), origem);
    assert.deepEqual(JSON.parse(String(init?.body)), body);
    return Response.json({ fechamento }, { status: 201 });
  };
  const response = await relayCaixas(input, base, [caixa, "fechamento"], backend);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { fechamento });
});

test("rejeita Origin divergente antes de consultar a sessão", async () => {
  const backend: typeof fetch = async () => assert.fail("A requisição não deveria alcançar o backend");
  assert.equal((await relayCaixas(request("POST", `filialId=${filial}`, "https://outra.example"), base, [], backend)).status, 403);
});

test("preserva Origin, sessão, chave e mensagem segura na rejeição de sangria", async () => {
  const backend: typeof fetch = async (url, init) => {
    if (String(url) === base + "/auth/session") return Response.json(admin);
    assert.equal(String(url), `${base}/empresas/${empresa}/filiais/${filial}/caixas/${caixa}/sangrias`);
    assert.equal(new Headers(init?.headers).get("Origin"), origem);
    assert.equal(new Headers(init?.headers).get("Cookie"), cookie);
    assert.equal(init?.cache, "no-store");
    assert.deepEqual(JSON.parse(String(init?.body)), payload);
    return Response.json({ code: "SALDO_INSUFICIENTE", message: "Saldo em dinheiro insuficiente.", requestId: "interno" }, { status: 409 });
  };
  const response = await relayCaixas(request("POST", `filialId=${filial}`), base, [caixa, "sangrias"], backend);
  assert.equal(response.status, 409);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { code: "SALDO_INSUFICIENTE" });
});
