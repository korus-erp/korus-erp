import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

test("recuperação valida e-mail sem simular envio nem enumerar contas", async () => {
  const source = await readSource("./password-recovery-form.tsx");

  assert.match(source, /validateRecoveryEmail/);
  assert.match(source, /Nenhuma solicitação foi enviada/);
  assert.match(source, /role="alert"/);
  assert.doesNotMatch(source, /fetch\(|axios|usuário encontrado|e-mail cadastrado/i);
});

test("nova senha valida confirmação e não consome nem persiste token", async () => {
  const [form, passwordInput] = await Promise.all([
    readSource("./new-password-form.tsx"),
    readSource("./password-input.tsx"),
  ]);

  assert.match(form, /validateNewPasswordFields/);
  assert.match(form, /autoComplete="new-password"/);
  assert.match(form, /serviço ainda não está disponível/);
  assert.match(passwordInput, /aria-label=\{visible \? "Ocultar senha" : "Mostrar senha"\}/);
  assert.match(passwordInput, /type=\{visible \? "text" : "password"\}/);

  for (const source of [form, passwordInput]) {
    assert.doesNotMatch(
      source,
      /localStorage|sessionStorage|document\.cookie|searchParams|\btoken\b/,
    );
  }
});
