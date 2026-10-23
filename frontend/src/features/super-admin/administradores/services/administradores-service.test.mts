import assert from "node:assert/strict";
import test from "node:test";
import { administradoresService, AdministradoresRequestError } from "./administradores-service.ts";

const empresaId = "b03c6164-29dd-48e1-a0b2-9c3552ef23d9";
const usuarioId = "014675bc-d16f-4d2d-b6a7-687996784c26";
const item = { id: usuarioId, empresaId, nome: "Admin", email: "Admin@empresa.test", estado: "PENDENTE_ATIVACAO",
  habilitada: false, createdAt: "2026-10-14T12:00:00.000Z", updatedAt: "2026-10-14T12:00:00.000Z" };

test("cliente usa a empresa da URL, credenciais same-origin e paginação do backend", async () => {
  await administradoresService.list(empresaId, 2, 20, undefined, async (input, init) => {
    assert.equal(input, `/api/super-admin/empresas/${empresaId}/administradores?pagina=2&limite=20`);
    assert.equal(init?.method, "GET");
    assert.equal(init?.credentials, "same-origin");
    assert.equal(new Headers(init?.headers).get("Cookie"), null);
    return Response.json({ itens: [item], total: 21, pagina: 2, limite: 20 });
  });
  await administradoresService.get(empresaId, usuarioId, undefined, async (input) => {
    assert.equal(input, `/api/super-admin/empresas/${empresaId}/administradores/${usuarioId}`);
    return Response.json(item);
  });
  await administradoresService.create(empresaId, { nome: " Admin ", email: " Admin@empresa.test " }, async (input, init) => {
    assert.equal(input, `/api/super-admin/empresas/${empresaId}/administradores`);
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), { nome: "Admin", email: "Admin@empresa.test" });
    return Response.json({ id: usuarioId, empresaId, estado: "PENDENTE_ATIVACAO" }, { status: 201 });
  });
  await administradoresService.getInviteStatus(empresaId, usuarioId, undefined, async (input) => {
    assert.equal(input, `/api/super-admin/empresas/${empresaId}/administradores/${usuarioId}/convite`);
    return Response.json({ estado: null, podeSolicitar: true });
  });
  await administradoresService.requestInvite(usuarioId, async (input, init) => {
    assert.equal(input, `/api/super-admin/administradores/${usuarioId}/convite`);
    assert.equal(init?.body, undefined);
    return Response.json({ estado: "SOLICITADO" }, { status: 202 });
  });
  await administradoresService.changeAccountStatus(usuarioId, "bloquear", " Motivo ", async (input, init) => {
    assert.equal(input, `/api/super-admin/usuarios/${usuarioId}/bloquear`);
    assert.deepEqual(JSON.parse(String(init?.body)), { justificativa: "Motivo" });
    return Response.json({ id: usuarioId, estado: "BLOQUEADA", habilitada: true }, { status: 201 });
  });
});

test("cliente classifica erros e rejeita resposta de outra empresa", async () => {
  for (const [status, kind] of [[400, "invalid"], [401, "unauthenticated"], [403, "forbidden"],
    [404, "not-found"], [409, "conflict"], [500, "unavailable"]] as const) {
    await assert.rejects(administradoresService.create(empresaId, { nome: "Admin", email: item.email },
      async () => new Response(null, { status })),
    (error) => error instanceof AdministradoresRequestError && error.kind === kind);
  }
  await assert.rejects(administradoresService.list(empresaId, 1, 20, undefined,
    async () => Response.json({ itens: [{ ...item, empresaId: usuarioId }], total: 1, pagina: 1, limite: 20 })),
  (error) => error instanceof AdministradoresRequestError && error.kind === "unavailable");
  await assert.rejects(administradoresService.get(empresaId, usuarioId, undefined,
    async () => Response.json({ ...item, id: empresaId })),
  (error) => error instanceof AdministradoresRequestError && error.kind === "unavailable");
  await assert.rejects(administradoresService.list(empresaId, 1, 20, undefined, async () => { throw Error("rede"); }),
    (error) => error instanceof AdministradoresRequestError && error.kind === "unavailable");
  await assert.rejects(administradoresService.getInviteStatus(empresaId, usuarioId, undefined,
    async () => Response.json({ estado: "FICTICIO", podeSolicitar: true })),
  (error) => error instanceof AdministradoresRequestError && error.kind === "unavailable");
  await assert.rejects(administradoresService.changeAccountStatus(usuarioId, "bloquear", "  ", async () => { throw Error(); }),
    (error) => error instanceof AdministradoresRequestError && error.kind === "invalid");
});
