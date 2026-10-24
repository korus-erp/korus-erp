import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("listagem preserva estados, tabela semântica e contexto consolidado seguro", async () => {
  const source = await readFile(new URL("./products-screen.tsx", import.meta.url), "utf8");
  assert.match(source, /Todas as filiais é um contexto somente de leitura/);
  assert.match(source, /API ainda não oferece uma listagem consolidada de produtos/);
  assert.match(source, /<TableCaption[^>]*>Produtos da filial selecionada/);
  assert.match(source, /<LoadingState/);
  assert.match(source, /<ErrorState/);
  assert.match(source, /<EmptyState/);
  assert.match(source, /role="alert"/);
  assert.doesNotMatch(source, /mock|fixture/i);
});
