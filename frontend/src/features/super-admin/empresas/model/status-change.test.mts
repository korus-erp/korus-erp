import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_EMPRESAS_QUERY } from "./empresa-list-item.ts";
import { createStatusChangeLock, normalizeStatusJustification, queryAfterStatusChange } from "./status-change.ts";

test("normaliza e valida justificativa por pontos de código Unicode", () => {
  assert.equal(normalizeStatusJustification("  Motivo formal  "), "Motivo formal");
  assert.equal(normalizeStatusJustification("😀".repeat(10)), "😀".repeat(10));
  assert.equal(normalizeStatusJustification("😀".repeat(500)), "😀".repeat(500));
  for (const value of [null, 12, "", "    ", "a".repeat(9), "a".repeat(501), "\ud800".repeat(10)]) {
    assert.equal(normalizeStatusJustification(value), null);
  }
});

test("trava confirmações consecutivas até a requisição terminar", () => {
  const lock = createStatusChangeLock();
  assert.equal(lock.acquire(), true);
  assert.equal(lock.pending, true);
  assert.equal(lock.acquire(), false);
  lock.release();
  assert.equal(lock.acquire(), true);
});

test("preserva filtros e página quando possível, corrigindo página que ficou vazia", () => {
  const query = { ...DEFAULT_EMPRESAS_QUERY, busca: "Loja", cnpj: "11222333000181", status: "ATIVA" as const, pagina: 3, limite: 2 };
  assert.equal(queryAfterStatusChange(query, 5), query);
  assert.deepEqual(queryAfterStatusChange(query, 4), { ...query, pagina: 2 });
  assert.deepEqual(queryAfterStatusChange(query, 0), { ...query, pagina: 1 });
});
