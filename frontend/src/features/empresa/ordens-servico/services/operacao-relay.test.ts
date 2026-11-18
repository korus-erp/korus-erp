import { expect, test, vi } from "vitest";
import { relayOs } from "./os-relay";
const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const base = "http://127.0.0.1:3333", token = "a".repeat(43);
const identity = { usuarioId: osId, perfil: "OPERACIONAL", empresaId: empresa, filialId: filial };
const body = { chaveIdempotencia: osId, caixaId: filial, numeroVersao: 1, meio: "PIX", valor: "10.00" };
const req = (query = `filialId=${filial}`, origin = "http://localhost:3000") => new Request(`http://localhost:3000/api/empresa/ordens-servico/${osId}/pagamentos?${query}`, { method: "POST", headers: { cookie: `korus_session=${token}`, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
test("encaminha comando real com sessão e Origin, sem recalcular valores", async () => {
  const backend = vi.fn().mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({ repetido: true }, { status: 201 }));
  const response = await relayOs(req(), base, { kind: "comando", osId, comando: "pagamentos" }, backend);
  expect(response.status).toBe(201);
  expect(String(backend.mock.calls[1][0])).toBe(`${base}/empresas/${empresa}/filiais/${filial}/ordens-servico/${osId}/pagamentos`);
  expect(JSON.parse(backend.mock.calls[1][1].body)).toEqual(body);
  expect(backend.mock.calls[1][1].headers).toMatchObject({ Cookie: `korus_session=${token}`, Origin: "http://localhost:3000" });
});
test("bloqueia CSRF, escrita consolidada, outra filial e atribuição pelo operacional", async () => {
  const target = { kind: "comando" as const, osId, comando: "pagamentos" as const };
  expect((await relayOs(req(undefined, "https://other.test"), base, target, vi.fn())).status).toBe(403);
  expect((await relayOs(req(""), base, target, vi.fn().mockResolvedValue(Response.json(identity)))).status).toBe(403);
  expect((await relayOs(req(`filialId=${osId}`), base, target, vi.fn().mockResolvedValue(Response.json(identity)))).status).toBe(403);
  expect((await relayOs(req(), base, { ...target, comando: "tecnico" }, vi.fn().mockResolvedValue(Response.json(identity)))).status).toBe(403);
});
test("consulta caixas abertos da filial e preserva erros seguros", async () => {
  const backend = vi.fn().mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json([], { status: 200 }));
  const request = new Request(`http://localhost:3000/api/empresa/caixas?filialId=${filial}&estado=ABERTO`, { headers: { cookie: `korus_session=${token}` } });
  expect((await relayOs(request, base, { kind: "caixas" }, backend)).status).toBe(200);
  expect(String(backend.mock.calls[1][0])).toBe(`${base}/empresas/${empresa}/filiais/${filial}/caixas?estado=ABERTO`);
  const denied = vi.fn().mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({ message: "SQL segredo" }, { status: 409 }));
  const response = await relayOs(req(), base, { kind: "comando", osId, comando: "pagamentos" }, denied);
  expect(response.status).toBe(409);
  expect(JSON.stringify(await response.json())).not.toContain("segredo");
});
