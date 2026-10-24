import assert from "node:assert/strict";
import test from "node:test";
import {
  categoriasSearchParams,
  formatarDataCategoria,
  isCategoria,
  isCategoriasPage,
  normalizeCategoriaInput,
  readCategoriasQuery,
  totalPaginasCategorias,
} from "./categoria.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const categoria = {
  id: "22222222-2222-4222-8222-222222222222",
  empresaId,
  nome: "Celulares",
  createdAt: "2026-09-09T12:00:00.000Z",
  updatedAt: "2026-09-09T12:00:00.000Z",
};

test("valida somente o contrato real de categoria e paginação", () => {
  assert.equal(isCategoria(categoria), true);
  assert.equal(isCategoria({ ...categoria, empresaId: "outro" }), false);
  assert.equal(isCategoriasPage({
    itens: [categoria], total: 1, pagina: 1, limite: 20,
  }), true);
  assert.equal(isCategoriasPage({
    itens: [categoria], total: 1, pagina: 1, limite: 101,
  }), false);
});

test("normaliza busca, paginação e corpo sem aceitar campos extras", () => {
  const query = readCategoriasQuery(new URLSearchParams(
    "busca=capas&pagina=2&limite=50",
  ));
  assert.deepEqual(query, { busca: "capas", pagina: 2, limite: 50 });
  assert.equal(categoriasSearchParams(query).toString(), "busca=capas&pagina=2&limite=50");
  assert.deepEqual(normalizeCategoriaInput({ nome: "  Capas  " }), { nome: "Capas" });
  assert.equal(normalizeCategoriaInput({ nome: "Capas", empresaId }), null);
  assert.equal(normalizeCategoriaInput({ nome: "   " }), null);
  assert.equal(totalPaginasCategorias(41, 20), 3);
  assert.equal(formatarDataCategoria(categoria.updatedAt), "09/09/2026");
});

test("aplica padrões seguros a paginação inválida", () => {
  assert.deepEqual(
    readCategoriasQuery(new URLSearchParams("pagina=0&limite=101")),
    { busca: "", pagina: 1, limite: 20 },
  );
});
