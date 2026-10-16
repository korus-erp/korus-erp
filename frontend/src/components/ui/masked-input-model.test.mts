import assert from "node:assert/strict";
import test from "node:test";
import { formatMask, maskRaw } from "./masked-input-model.ts";

test("CPF aceita colagem com máscara e limita a onze dígitos", () => {
  assert.equal(maskRaw("123.456.789-09", "cpf"), "12345678909");
  assert.equal(formatMask("12345678909", "cpf"), "123.456.789-09");
  assert.equal(maskRaw("123456789099", "cpf"), "12345678909");
});

test("CNPJ preserva caracteres alfanuméricos do contrato", () => {
  assert.equal(maskRaw("12.ABC.345/01DE-35", "cnpj"), "12ABC34501DE35");
  assert.equal(formatMask("12abc34501de35", "cnpj"), "12.ABC.345/01DE-35");
});

test("telefone alterna entre formatos fixo e móvel", () => {
  assert.equal(formatMask("1133334444", "phone"), "(11) 3333-4444");
  assert.equal(formatMask("11933334444", "phone"), "(11) 93333-4444");
});
