import { expect, test } from "vitest";
import { cpfValido, telefoneValido, validarRecepcao, validarProposta, type Recepcao, type PropostaInput, isPagina, isDetalhe } from "./os";
const command: Recepcao = { chaveIdempotencia: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cliente: { cpf: "529.982.247-25", nome: "Ana", telefone: "(11) 98888-7777" }, aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] }, defeitoRelatado: "Tela quebrada", checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }] };
test("valida CPF, telefone, identificação e checklist conforme recepção", () => {
  expect(cpfValido(command.cliente.cpf)).toBe(true);
  expect(cpfValido("11111111111")).toBe(false);
  expect(telefoneValido(command.cliente.telefone)).toBe(true);
  expect(telefoneValido("123")).toBe(false);
  expect(validarRecepcao(command)).toBeNull();
  expect(validarRecepcao({ ...command, checklist: [] })).toMatch(/checklist/);
  expect(validarRecepcao({ ...command, checklist: [{ item: "", condicao: "Boa", observacao: null }] })).toMatch(/checklist/);
  expect(validarRecepcao({ ...command, cliente: { ...command.cliente, cpf: "123" } })).toMatch(/CPF/);
  expect(validarRecepcao({ ...command, cliente: { ...command.cliente, telefone: "123" } })).toMatch(/telefone/);
  expect(validarRecepcao({ ...command, aparelho: { marca: null, modelo: null, cor: null, identificadores: [] } })).toMatch(/aparelho/);
});
test("separa orçamento discriminado de preço acordado", () => {
  const base: PropostaInput = { chaveIdempotencia: command.chaveIdempotencia, tipo: "ORCAMENTO", diagnostico: "Trocar tela", itens: [{ descricao: "Tela", quantidade: 1, valorUnitario: "299.90" }] };
  expect(validarProposta(base)).toBeNull();
  expect(validarProposta({ ...base, valorTotal: "299.90" })).toMatch(/sem informar valor total/);
  expect(validarProposta({ ...base, itens: [] })).toMatch(/itens/);
  expect(validarProposta({ ...base, tipo: "PRECO_ACORDADO", itens: undefined, valorTotal: "299.90" })).toBeNull();
  expect(validarProposta({ ...base, tipo: "PRECO_ACORDADO", valorTotal: "299.90" })).toMatch(/sem itens/);
});
test("rejeita resposta de listagem e detalhe inesperada", () => {
  expect(isPagina({ itens: [{ id: "fake" }], total: 1, pagina: 1, limite: 20 })).toBe(false);
  expect(isDetalhe({ id: "fake", recibos: [{ versao: 1 }] })).toBe(false);
});
