import assert from "node:assert/strict";
import test from "node:test";
import { companyPatch, firstInvalidCompanyField, isEmpresaCriada, normalizeCadastro, normalizeCnpj, normalizeCompany } from "./empresa-cadastro.ts";

const empresa = { razaoSocial: "Exemplo Ltda", nomeFantasia: "Exemplo", cnpj: "11222333000181" };
const cadastro = { ...empresa, primeiraFilial: { nome: "Matriz", cnpj: empresa.cnpj, endereco: "Rua A, 10", contato: "contato@exemplo.test" },
  administrador: { nome: "Administrador Exemplo", email: "Admin@exemplo.test" } };

test("normaliza empresa, primeira filial e primeiro administrador no mesmo payload, preservando caixa do e-mail", () => {
  assert.deepEqual(normalizeCadastro({ ...cadastro, razaoSocial: " Exemplo Ltda ", cnpj: "11.222.333/0001-81" }), cadastro);
  assert.deepEqual(normalizeCadastro({ ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, cnpj: "11222333000262" } })?.primeiraFilial.cnpj, "11222333000262");
  assert.deepEqual(normalizeCadastro({ ...cadastro, administrador: { nome: " Administrador Exemplo ", email: " Admin@exemplo.test " } })?.administrador,
    cadastro.administrador);
  assert.equal(normalizeCadastro({ ...cadastro, administrador: { ...cadastro.administrador, nome: ` ${"A".repeat(200)} ` } })?.administrador.nome,
    "A".repeat(200));
});

test("rejeita campos obrigatórios, e-mail inválido, CNPJ, raiz incompatível e campos extras", () => {
  for (const input of [
    { ...cadastro, razaoSocial: " " },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, endereco: "" } },
    { ...cadastro, cnpj: "11222333000182" },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, cnpj: "00000000000191" } },
    { ...cadastro, extra: "x" },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, ativa: true } },
    { ...cadastro, administrador: { ...cadastro.administrador, nome: "" } },
    { ...cadastro, administrador: { ...cadastro.administrador, email: "" } },
    { ...cadastro, administrador: { ...cadastro.administrador, email: "inválido" } },
    { ...cadastro, administrador: { ...cadastro.administrador, email: "a".repeat(251) + "@x.y" } },
    { ...cadastro, administrador: { ...cadastro.administrador, nome: "a".repeat(201) } },
    { ...cadastro, administrador: { ...cadastro.administrador, perfil: "ADMIN_EMPRESA" } },
    { ...cadastro, administrador: { nome: cadastro.administrador.nome } },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, nome: "" } },
  ]) assert.equal(normalizeCadastro(input), null);
  assert.equal(normalizeCnpj("11.222.333/0001-81"), empresa.cnpj);
});

test("PATCH inclui somente campos modificados e recusa campos extras ou corpo vazio", () => {
  const current = { ...empresa, id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9", status: "ATIVA" as const,
    createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z" };
  assert.deepEqual(companyPatch(current, empresa), {});
  assert.deepEqual(companyPatch(current, { ...empresa, nomeFantasia: " Nova Loja " }), { nomeFantasia: "Nova Loja" });
  assert.equal(normalizeCompany({ status: "BLOQUEADA" }, true), null);
  assert.equal(normalizeCompany({}, true), null);
  assert.equal(normalizeCompany({ cnpj: "inválido" }, true), null);
});

test("identifica o primeiro campo inválido na ordem visual para cadastro e edição", () => {
  assert.equal(firstInvalidCompanyField({ ...cadastro, razaoSocial: "" }, true), "empresa-razao");
  assert.equal(firstInvalidCompanyField({ ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, cnpj: "00000000000191" } }, true), "filial-cnpj");
  assert.equal(firstInvalidCompanyField({ ...cadastro, administrador: { ...cadastro.administrador, nome: "" } }, true), "administrador-nome");
  assert.equal(firstInvalidCompanyField({ ...cadastro, administrador: { ...cadastro.administrador, email: "inválido" } }, true), "administrador-email");
  assert.equal(firstInvalidCompanyField({ ...cadastro, cnpj: "inválido" }, false), "empresa-cnpj-edit");
  assert.equal(firstInvalidCompanyField(cadastro, true), null);
  assert.equal(firstInvalidCompanyField(cadastro, false), null);
});

test("aceita apenas resposta 201 com administrador pendente da mesma empresa", () => {
  const item = { ...empresa, id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9", status: "ATIVA",
    createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z" };
  const administrador = { id: "014675bc-d16f-4d2d-b6a7-687996784c26", empresaId: item.id, estado: "PENDENTE_ATIVACAO" };
  assert.equal(isEmpresaCriada({ ...item, administrador }), true);
  assert.equal(isEmpresaCriada(item), false);
  assert.equal(isEmpresaCriada({ ...item, administrador: { ...administrador, empresaId: "014675bc-d16f-4d2d-b6a7-687996784c26" } }), false);
  assert.equal(isEmpresaCriada({ ...item, administrador: { ...administrador, estado: "ATIVA" } }), false);
});
