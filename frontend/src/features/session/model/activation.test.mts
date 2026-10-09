import assert from "node:assert/strict";
import test from "node:test";
import {
  activationTokenFromFragment,
  validateActivationPassword,
} from "./activation.ts";

test("lê somente um token válido no fragmento, recusando links ausentes e ambíguos", () => {
  const token = "a".repeat(43);
  assert.equal(activationTokenFromFragment(`#token=${token}`), token);
  for (const value of [
    "",
    "#token=curto",
    `#token=${token}&token=${token}`,
    `#token=${"!".repeat(43)}`,
  ]) {
    assert.equal(activationTokenFromFragment(value), undefined);
  }
});

test("valida confirmação e limites de 8–36 caracteres com letras e números, sem aparar a senha", () => {
  for (const length of [8, 36]) {
    const senha = "a".repeat(length - 1) + "1";
    assert.equal(validateActivationPassword(senha, senha).valid, true);
  }
  for (const length of [0, 7, 37]) {
    const senha = "a".repeat(length);
    assert.equal(validateActivationPassword(senha, senha).valid, false);
  }
  assert.equal(
    validateActivationPassword("senha-valida-123", "outra-senha-123").valid,
    false,
  );
  assert.equal(validateActivationPassword(null, null).valid, false);
  for (const senha of ["somenteletras", "12345678", "        "]) {
    assert.equal(validateActivationPassword(senha, senha).valid, false);
  }
  for (const senha of ["áéíóúç12", "senha!12", " abcde1 "]) {
    assert.equal(validateActivationPassword(senha, senha).valid, true);
  }
});
