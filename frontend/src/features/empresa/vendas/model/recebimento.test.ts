import { expect, test } from "vitest";
import { comporRecebimentos, pagamentosHttp } from "./recebimento";

test("dinheiro gera troco após pagamentos eletrônicos sem perder centavos", () => {
  expect(comporRecebimentos("24.70", [
    { meio: "PIX", valor: "10.00" }, { meio: "DINHEIRO", valor: "20.00" },
  ])).toMatchObject({ restante: BigInt(0), troco: BigInt(530), dinheiro: BigInt(2000), erro: "" });
  expect(comporRecebimentos("24.70", [{ meio: "PIX", valor: "25.00" }]).erro).not.toBe("");
  expect(comporRecebimentos("0.00", []).erro).toBe("");
  expect(comporRecebimentos("0.00", [{ meio: "DINHEIRO", valor: "1.00" }]).erro).not.toBe("");
});

test("dois cartões preservam valores e parcelamentos no contrato de conclusão", () => {
  expect(pagamentosHttp([
    { meio: "CARTAO_CREDITO", valor: "100.00", parcelas: 2 },
    { meio: "CARTAO_CREDITO", valor: "50.00", parcelas: 3 },
  ])).toEqual([
    { meio: "CARTAO_CREDITO", valor: "100.00", parcelas: 2, confirmadoManualmente: true },
    { meio: "CARTAO_CREDITO", valor: "50.00", parcelas: 3, confirmadoManualmente: true },
  ]);
});
