import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

test("usa Button com loading, trava duplicidade e permite nova tentativa", async () => {
  const source = await readSource("./logout-button.tsx");
  assert.match(source, /<Button[\s\S]*?loading=\{submitting\}/);
  assert.match(source, /if \(pending\.current\) return/);
  assert.match(source, /pending\.current = true/);
  assert.match(source, /pending\.current = false/);
  assert.match(source, /Verifique sua conexão e tente novamente/);
  assert.match(source, /role="alert"/);
  assert.doesNotMatch(source, /<button/);
});

test("faz navegação completa após resultado conclusivo sem acessar token", async () => {
  const [button, client, relay] = await Promise.all([
    readSource("./logout-button.tsx"),
    readSource("../services/logout-service.ts"),
    readSource("../services/logout-relay.ts"),
  ]);
  assert.match(button, /await logout\(\)/);
  assert.match(button, /window\.location\.replace\("\/login"\)/);
  for (const source of [button, client, relay]) {
    assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie/);
  }
  assert.doesNotMatch(button, /korus_session|token/);
  assert.doesNotMatch(client, /korus_session|token/);
});
