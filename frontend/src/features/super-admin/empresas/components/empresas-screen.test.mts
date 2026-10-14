import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("ações e confirmação mantêm nomes acessíveis e feedback semântico", async () => {
  const source = await readFile(new URL("./empresas-screen.tsx", import.meta.url), "utf8");
  assert.match(source, /aria-label=\{`Ações da empresa \$\{empresa\.nomeFantasia\}`\}/);
  assert.match(source, /<DialogTitle>/);
  assert.match(source, /<DialogDescription>/);
  assert.match(source, /<p[^>]+role="status"/);
  assert.match(source, /<p[^>]+role="alert"/);
  assert.match(source, /loading=\{operationBusy\}/);
  assert.match(source, /statusLock\.current\.acquire\(\)/);
});
