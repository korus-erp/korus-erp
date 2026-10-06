import assert from "node:assert/strict";
import test from "node:test";
import {
  filterEmpresas,
  formatTotalFiliais,
  getTotalPages,
  paginateEmpresas,
  type EmpresaListItem,
} from "./empresa-list-item.ts";

const empresas: EmpresaListItem[] = [
  {
    id: "emp-001",
    razaoSocial: "Aurora Mobile Comércio Ltda.",
    nomeFantasia: "Aurora Mobile",
    cnpj: "12.345.678/0001-95",
    totalFiliais: 1,
    status: "ativa",
  },
  {
    id: "emp-002",
    razaoSocial: "Conecta Telecomunicações Ltda.",
    nomeFantasia: "Conecta",
    cnpj: "23.456.789/0001-95",
    totalFiliais: 3,
    status: "bloqueada",
  },
];

test("busca a projeção administrativa pelos campos cadastrais disponíveis", () => {
  assert.deepEqual(
    filterEmpresas(empresas, "comercio").map(({ id }) => id),
    ["emp-001"],
  );
  assert.deepEqual(
    filterEmpresas(empresas, "23.456").map(({ id }) => id),
    ["emp-002"],
  );
});

test("pagina sem transformar a fixture em contrato de API", () => {
  assert.equal(getTotalPages(7, 5), 2);
  assert.deepEqual(paginateEmpresas(empresas, 2, 1), [empresas[1]]);
});

test("formata somente a contagem agregada de filiais", () => {
  assert.equal(formatTotalFiliais(1), "1 filial");
  assert.equal(formatTotalFiliais(3), "3 filiais");
});
