import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

test("usa o Design System e mantém campos e erros acessíveis", async () => {
  const source = await readSource("./login-form.tsx");
  assert.match(source, /<Input[\s\S]*?name="email"[\s\S]*?type="email"/);
  assert.match(source, /<PasswordInput[\s\S]*?name="senha"/);
  assert.match(source, /<Label htmlFor="email">/);
  assert.match(source, /<Label htmlFor="senha">/);
  assert.match(source, /href="\/recuperar-senha"/);
  assert.match(source, /aria-invalid/);
  assert.match(source, /role="alert"/);
  assert.match(source, /<Button[\s\S]*?loading=\{submitting\}/);
  assert.match(source, /pending\.current/);
  assert.doesNotMatch(source, /<input|<button/);
});

test("redireciona pelo destino existente e não persiste token no JavaScript", async () => {
  const [form, client, relay] = await Promise.all([
    readSource("./login-form.tsx"),
    readSource("../services/login-service.ts"),
    readSource("../services/login-relay.ts"),
  ]);
  assert.match(form, /window\.location\.replace\(destinoDoPerfil\(identity\.perfil\)\)/);
  for (const source of [form, client, relay]) {
    assert.doesNotMatch(source, /localStorage|sessionStorage|document\.cookie/);
  }
  assert.doesNotMatch(client, /token/);
});
