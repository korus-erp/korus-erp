import assert from "node:assert/strict";
import test from "node:test";
import {
  formatarPreco,
  isProdutosPage,
  produtoApiSearchParams,
  produtosSearchParams,
  readProdutosQuery,
  rotuloCondicao,
} from "./produto.ts";
import { isCategoriasPage } from "../../categorias/model/categoria.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const categoriaId = "33333333-3333-4333-8333-333333333333";
const produtoId = "44444444-4444-4444-8444-444444444444";
const timestamp = "2026-10-23T20:00:00.000Z";

const produto = {
  id: produtoId,
  empresaId,
  filialId,
  categoriaId,
  nome: "Telefone X",
  marca: "Korus",
  modelo: null,
  cor: null,
  armazenamento: null,
  condicao: "NOVO",
  bateria: null,
  garantia: null,
  codigoBarras: null,
  precoCusto: null,
  precoVenda: "1999.90",
  excluidoEm: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

test("lê e serializa somente filtros previstos no contrato", () => {
  const params = new URLSearchParams(
    `filialId=${filialId}&busca= Telefone &categoriaId=${categoriaId}&condicao=NOVO&pagina=2&limite=50`,
  );
  const query = readProdutosQuery(params);
  assert.deepEqual(query, {
    filialId,
    busca: " Telefone ",
    categoriaId,
    condicao: "NOVO",
    pagina: 2,
    limite: 50,
  });
  assert.equal(
    produtosSearchParams(query).toString(),
    `busca=Telefone&categoriaId=${categoriaId}&condicao=NOVO&pagina=2&limite=50&filialId=${filialId}`,
  );
  assert.equal(produtoApiSearchParams(query).has("filialId"), false);
  assert.equal(readProdutosQuery(new URLSearchParams("filialId=invalida&pagina=0")).filialId, "");
  assert.equal(readProdutosQuery(new URLSearchParams(), filialId).filialId, filialId);
  assert.equal(
    readProdutosQuery(
      new URLSearchParams("filialId=55555555-5555-4555-8555-555555555555"),
      filialId,
    ).filialId,
    filialId,
  );
});

test("valida páginas de produtos e categorias sem aceitar preço numérico", () => {
  assert.equal(isProdutosPage({ itens: [produto], total: 1, pagina: 1, limite: 20 }), true);
  assert.equal(isProdutosPage({
    itens: [{ ...produto, precoVenda: 1999.9 }], total: 1, pagina: 1, limite: 20,
  }), false);
  assert.equal(isCategoriasPage({
    itens: [{ id: categoriaId, empresaId, nome: "Celulares", createdAt: timestamp, updatedAt: timestamp }],
    total: 1,
    pagina: 1,
    limite: 100,
  }), true);
});

test("formata preço decimal sem cálculo binário e traduz condição", () => {
  assert.equal(formatarPreco("1999999.90"), "R$ 1.999.999,90");
  assert.equal(rotuloCondicao("NOVO"), "Novo");
  assert.equal(rotuloCondicao("SEMINOVO"), "Seminovo");
  assert.equal(rotuloCondicao(null), "Não informada");
});
