import assert from "node:assert/strict";
import test from "node:test";
import { validateLoginFields } from "./login.ts";

test("valida os dois campos sem normalizar senha ou caixa do e-mail", () => {
  assert.deepEqual(validateLoginFields("  Pessoa@Empresa.com  ", " senha "), {
    valid: true,
    credentials: { email: "Pessoa@Empresa.com", senha: " senha " },
  });
});

test("rejeita campos ausentes e formato de e-mail inválido", () => {
  assert.deepEqual(validateLoginFields("", ""), {
    valid: false,
    errors: {
      email: "Informe seu e-mail.",
      senha: "Informe sua senha.",
    },
  });
  assert.deepEqual(validateLoginFields("email-invalido", "segredo"), {
    valid: false,
    errors: { email: "Informe um e-mail válido." },
  });
});
