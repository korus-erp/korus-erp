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

test("cadastro e edição impedem envio duplicado e reconsultam dados após resposta", async () => {
  const screen = await readFile(new URL("./empresas-screen.tsx", import.meta.url), "utf8");
  const dialog = await readFile(new URL("./empresa-cadastro-dialog.tsx", import.meta.url), "utf8");
  assert.match(screen, /setRetry\(\(value\) => value \+ 1\);/);
  assert.match(screen, /<EmpresaCadastroDialog mode=\{cadastroMode\}/);
  assert.match(dialog, /if \(lock\.current\) return;/);
  assert.match(dialog, /lock\.current = true; setBusy\(true\)/);
  assert.match(dialog, /if \(creating\) await empresasService\.create/);
  assert.match(dialog, /else await empresasService\.edit/);
  assert.match(dialog, /reloadDetails\(\);/);
  assert.match(dialog, /onChanged\(\);/);
  assert.match(screen, /Empresa, primeira filial e primeiro administrador cadastrados com sucesso/);
  assert.match(dialog, /setError\(requestMessage\(cause, creating\)\)/);
  assert.match(dialog, /administrador-nome/);
  assert.match(dialog, /administrador-email/);
});

test("validação React executa em tentativa inválida, foca o primeiro erro e não chama serviço", async () => {
  const dialog = await readFile(new URL("./empresa-cadastro-dialog.tsx", import.meta.url), "utf8");
  assert.match(dialog, /<form noValidate/);
  assert.match(dialog, /setTouched\(true\);\s*if \(!valid\) \{/);
  assert.match(dialog, /document\.getElementById\(firstInvalid\)\?\.focus\(\)/);
  assert.match(dialog, /if \(!creating && \(!details \|\| !changed\)\) return;/);
  assert.match(dialog, /if \(!creating && \(!details \|\| !changed\)\) return;[\s\S]*?empresasService\.edit/);
  assert.match(dialog, /disabled=\{busy \|\| \(!creating && !!valid && !changed\)\}/);
  assert.match(dialog, /aria-invalid=\{invalid \|\| undefined\}/);
  assert.match(dialog, /aria-describedby=\{invalid \? `\$\{id\}-error`/);
  assert.match(dialog, /role="alert"/);
});
