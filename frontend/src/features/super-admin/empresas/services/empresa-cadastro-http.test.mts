import assert from "node:assert/strict";
import test from "node:test";
import { createEmpresa, editEmpresa, EmpresasRequestError, getEmpresa } from "./http-empresas-service.ts";

const item = { id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9", razaoSocial: "Exemplo Ltda", nomeFantasia: "Exemplo",
  cnpj: "11222333000181", status: "ATIVA", createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z" };
const cadastro = { razaoSocial: item.razaoSocial, nomeFantasia: item.nomeFantasia, cnpj: item.cnpj,
  primeiraFilial: { nome: "Matriz", cnpj: item.cnpj, endereco: "Rua A", contato: "contato@exemplo.test" },
  administrador: { nome: "Administrador Exemplo", email: "Admin@exemplo.test" } };
const created = { ...item, administrador: { id: "014675bc-d16f-4d2d-b6a7-687996784c26", empresaId: item.id, estado: "PENDENTE_ATIVACAO" } };

test("cliente envia POST único, GET e PATCH parcial sem ler cookie", async () => {
  const calls: string[] = [];
  const result = await createEmpresa(cadastro, async (input, init) => {
    calls.push("POST");
    assert.equal(input, "/api/super-admin/empresas");
    assert.equal(init?.credentials, "same-origin");
    assert.equal(new Headers(init?.headers).get("Cookie"), null);
    assert.deepEqual(JSON.parse(String(init?.body)), cadastro);
    return Response.json(created, { status: 201 });
  });
  assert.deepEqual(result, created);
  assert.deepEqual(calls, ["POST"]);
  await getEmpresa(item.id, undefined, async (input, init) => {
    calls.push("GET");
    assert.equal(input, `/api/super-admin/empresas/${item.id}`);
    assert.equal(init?.cache, "no-store");
    return Response.json(item);
  });
  await editEmpresa(item.id, { nomeFantasia: " Nova Loja " }, async (input, init) => {
    calls.push("PATCH");
    assert.equal(input, `/api/super-admin/empresas/${item.id}`);
    assert.equal(init?.body, JSON.stringify({ nomeFantasia: "Nova Loja" }));
    return Response.json({ ...item, nomeFantasia: "Nova Loja" });
  });
  assert.deepEqual(calls, ["POST", "GET", "PATCH"]);
});

test("cliente classifica erros e rejeita respostas inválidas", async () => {
  for (const [status, kind] of [[400, "invalid-request"], [401, "unauthenticated"], [403, "forbidden"],
    [404, "not-found"], [409, "conflict"], [500, "unavailable"]] as const) {
    await assert.rejects(editEmpresa(item.id, { nomeFantasia: "Outro" }, async () => new Response(null, { status })),
      (error) => error instanceof EmpresasRequestError && error.kind === kind);
  }
  await assert.rejects(getEmpresa(item.id, undefined, async () => Response.json({ ...item, status: "OUTRO" })),
    (error) => error instanceof EmpresasRequestError && error.kind === "unavailable");
  await assert.rejects(getEmpresa(item.id, undefined, async () => { throw Error("rede"); }),
    (error) => error instanceof EmpresasRequestError && error.kind === "unavailable");
  await assert.rejects(createEmpresa(cadastro, async () => new Response(null, { status: 409 })),
    (error) => error instanceof EmpresasRequestError && error.kind === "conflict");
  await assert.rejects(createEmpresa(cadastro, async () => Response.json(item, { status: 201 })),
    (error) => error instanceof EmpresasRequestError && error.kind === "unavailable");
  let calls = 0;
  for (const administrator of [{ ...cadastro.administrador, nome: "" }, { ...cadastro.administrador, email: "" },
    { ...cadastro.administrador, email: "inválido" }]) {
    assert.throws(() => createEmpresa({ ...cadastro, administrador: administrator }, async () => { calls++; return Response.json(created, { status: 201 }); }),
      (error) => error instanceof EmpresasRequestError && error.kind === "invalid-request");
  }
  assert.equal(calls, 0);
  assert.throws(() => editEmpresa(item.id, { status: "BLOQUEADA" } as never, async () => { throw Error("não enviar"); }),
    (error) => error instanceof EmpresasRequestError && error.kind === "invalid-request");
});
