import assert from "node:assert/strict";
import test from "node:test";
import { companyPatch, firstInvalidCompanyField, normalizeCadastro, normalizeCnpj, normalizeCompany } from "./empresa-cadastro.ts";

const empresa = { razaoSocial: "Exemplo Ltda", nomeFantasia: "Exemplo", cnpj: "11222333000181" };
const cadastro = { ...empresa, primeiraFilial: { nome: "Matriz", cnpj: empresa.cnpj, endereco: "Rua A, 10", contato: "contato@exemplo.test" } };

test("normaliza cadastro com primeira filial no mesmo payload", () => {
  assert.deepEqual(normalizeCadastro({ ...cadastro, razaoSocial: " Exemplo Ltda ", cnpj: "11.222.333/0001-81" }), cadastro);
  assert.deepEqual(normalizeCadastro({ ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, cnpj: "11222333000262" } })?.primeiraFilial.cnpj, "11222333000262");
});

test("rejeita campos obrigatórios, CNPJ e raiz incompatível", () => {
  for (const input of [
    { ...cadastro, razaoSocial: " " },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, endereco: "" } },
    { ...cadastro, cnpj: "11222333000182" },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, cnpj: "00000000000191" } },
    { ...cadastro, extra: "x" },
    { ...cadastro, primeiraFilial: { ...cadastro.primeiraFilial, ativa: true } },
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
  assert.equal(firstInvalidCompanyField({ ...cadastro, cnpj: "inválido" }, false), "empresa-cnpj-edit");
  assert.equal(firstInvalidCompanyField(cadastro, true), null);
  assert.equal(firstInvalidCompanyField(cadastro, false), null);
});
