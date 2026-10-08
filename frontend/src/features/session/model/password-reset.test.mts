import assert from "node:assert/strict";
import test from "node:test";

import {
  validateNewPasswordFields,
  validateRecoveryEmail,
} from "./password-reset.ts";

test("valida e normaliza somente o e-mail de recuperação", () => {
  assert.deepEqual(validateRecoveryEmail("  Pessoa@Empresa.com  "), {
    valid: true,
    email: "Pessoa@Empresa.com",
  });
  assert.deepEqual(validateRecoveryEmail("email-invalido"), {
    valid: false,
    errors: { email: "Informe um e-mail válido." },
  });
  assert.deepEqual(validateRecoveryEmail(""), {
    valid: false,
    errors: { email: "Informe seu e-mail." },
  });
});

test("exige a nova senha e uma confirmação idêntica sem inventar complexidade", () => {
  assert.deepEqual(validateNewPasswordFields("", ""), {
    valid: false,
    errors: {
      senha: "Informe a nova senha.",
      confirmacaoSenha: "Confirme a nova senha.",
    },
  });
  assert.deepEqual(validateNewPasswordFields("segredo", "diferente"), {
    valid: false,
    errors: { confirmacaoSenha: "As senhas não coincidem." },
  });
  assert.deepEqual(validateNewPasswordFields(" senha ", " senha "), {
    valid: true,
  });
});
