import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("mantém tabela, estados e formulário acessíveis sem dados simulados", async () => {
  const source = await readFile(new URL("./categories-screen.tsx", import.meta.url), "utf8");
  assert.match(source, /<TableCaption[^>]*>/);
  assert.match(source, /<LoadingState/);
  assert.match(source, /<ErrorState/);
  assert.match(source, /<EmptyState/);
  assert.match(source, /<DialogTitle>/);
  assert.match(source, /<Label htmlFor="category-name">/);
  assert.match(source, /aria-invalid=/);
  assert.match(source, /submitGuard\.current/);
  assert.doesNotMatch(source, /fixture|mock/i);
});
