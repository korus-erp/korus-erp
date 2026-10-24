import assert from "node:assert/strict";
import test from "node:test";
import {
  relayFiliaisAtivas,
  relayValidacaoFilial,
} from "./filial-context-relay.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const token = "a".repeat(43);
const backendUrl = "http://127.0.0.1:3333";

function browserRequest(path: string) {
  return new Request(`http://localhost:3000${path}`, {
    headers: { Cookie: `tema=claro; korus_session=${token}` },
  });
}

test("encaminha listagem e validação de filial com o cookie opaco", async () => {
  const calls: string[] = [];
  const backendRequest: typeof fetch = async (input, init) => {
    calls.push(String(input));
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("Cookie"), `korus_session=${token}`);
    return Response.json(calls.length === 1
      ? [{ id: filialId, nome: "Matriz" }]
      : { scope: "FILIAL", access: "READ_WRITE" });
  };
  assert.equal((await relayFiliaisAtivas(
    browserRequest(`/api/empresa/empresas/${empresaId}/filiais`),
    backendUrl,
    empresaId,
    backendRequest,
  )).status, 200);
  assert.equal((await relayValidacaoFilial(
    browserRequest(`/api/empresa/empresas/${empresaId}/filiais/${filialId}/contexto`),
    backendUrl,
    empresaId,
    filialId,
    backendRequest,
  )).status, 200);
  assert.deepEqual(calls, [
    `${backendUrl}/empresas/${empresaId}/filiais`,
    `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/contexto`,
  ]);
});

test("rejeita IDs, parâmetros e sessão inválidos antes do backend", async () => {
  const never: typeof fetch = async () => { throw Error("chamada inesperada"); };
  assert.equal((await relayFiliaisAtivas(
    browserRequest(`/api/empresa/empresas/invalida/filiais`),
    backendUrl,
    "invalida",
    never,
  )).status, 400);
  assert.equal((await relayFiliaisAtivas(
    browserRequest(`/api/empresa/empresas/${empresaId}/filiais?extra=1`),
    backendUrl,
    empresaId,
    never,
  )).status, 400);
  const withoutSession = new Request(`http://localhost:3000/api/empresa/empresas/${empresaId}/filiais`);
  assert.equal((await relayFiliaisAtivas(
    withoutSession,
    backendUrl,
    empresaId,
    never,
  )).status, 401);
});
