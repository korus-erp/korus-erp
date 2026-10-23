import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_EMPRESAS_QUERY, empresasSearchParams, getTotalPages,
  isEmpresasPage, readEmpresasQuery,
} from "./empresa-list-item.ts";

const item = {
  id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9",
  razaoSocial: "Empresa Exemplo Ltda",
  nomeFantasia: "Exemplo",
  cnpj: "11222333000181",
  status: "ATIVA",
  createdAt: "2026-10-13T19:00:00.000Z",
  updatedAt: "2026-10-13T19:00:00.000Z",
};

test("serializa busca, CNPJ exato, status e paginação para o backend", () => {
  const params = empresasSearchParams({
    busca: "  Loja & Cia  ", cnpj: "11.222.333/0001-81",
    status: "BLOQUEADA", pagina: 3, limite: 20,
  });
  assert.equal(params.toString(), "busca=Loja+%26+Cia&cnpj=11.222.333%2F0001-81&status=BLOQUEADA&pagina=3&limite=20");
  assert.deepEqual(readEmpresasQuery(params), {
    busca: "Loja & Cia", cnpj: "11.222.333/0001-81",
    status: "BLOQUEADA", pagina: 3, limite: 20,
  });
  assert.equal(empresasSearchParams(DEFAULT_EMPRESAS_QUERY).toString(), "pagina=1&limite=20");
  assert.deepEqual(readEmpresasQuery(new URLSearchParams("pagina=-1&limite=999&status=OUTRO")), DEFAULT_EMPRESAS_QUERY);
});

test("aceita páginas com empresas ativas, bloqueadas e resultado vazio sem totalFiliais", () => {
  assert.equal(isEmpresasPage({ itens: [item, { ...item, status: "BLOQUEADA" }], total: 2, pagina: 1, limite: 20 }), true);
  assert.equal(isEmpresasPage({ itens: [], total: 0, pagina: 1, limite: 20 }), true);
  assert.equal(isEmpresasPage({ itens: [{ ...item, status: "INVÁLIDO" }], total: 1, pagina: 1, limite: 20 }), false);
  assert.equal("totalFiliais" in item, false);
});

test("calcula páginas a partir do total do servidor", () => {
  assert.equal(getTotalPages(41, 20), 3);
  assert.equal(getTotalPages(0, 20), 0);
});
