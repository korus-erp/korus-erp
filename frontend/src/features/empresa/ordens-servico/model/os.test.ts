import { expect, test } from "vitest";
import { cpfValido, formatarDataDocumento, isDetalhe, isPagina, telefoneValido, validarRecepcao, validarProposta, type Recepcao, type PropostaInput } from "./os";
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
test("valida conclusão, garantia, retirada e recibo do detalhe", () => {
  const now = "2026-11-16T12:00:00.000Z";
  const osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", empresaId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", filialId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const detalhe = { id: osId, empresaId, filialId, situacao: "ENCERRADA", motivoEncerramento: "REPARO_REALIZADO", criadaEm: now, atualizadaEm: now, cliente: { cpf: "52998224725", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: "A15", cor: "Azul", identificadores: [{ tipo: "IMEI", valor: "356789012345678" }] }, defeitoRelatado: "Tela", checklistEstruturaVersao: 1, checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }], custodia: [{ tipo: "RECEBIMENTO_FILIAL", observacao: null, ocorridoEm: now }], conclusao: { numeroVersao: 1, resultadoTecnico: "Tela trocada", condicaoFinal: "Funcionando", concluidaEm: now, concluidaPor: osId }, garantia: { propostaId: osId, termos: "90 dias", inicioEm: now }, retirada: { recebedorIdentificacao: "Ana", entregueEm: now, entreguePor: osId }, recibo: { versao: 1, conteudo: { situacao: "RECEBIDA" }, geradoEm: now }, propostas: [], propostaVigente: null, recibos: [{ versao: 1, conteudo: { situacao: "RECEBIDA" }, geradoEm: now }] };
  expect(isDetalhe(detalhe)).toBe(true);
  expect(isDetalhe({ ...detalhe, conclusao: null, garantia: null, retirada: null, recibo: null })).toBe(true);
  expect(isDetalhe({ ...detalhe, garantia: { ...detalhe.garantia, inicioEm: null } })).toBe(true);
  expect(isDetalhe({ ...detalhe, conclusao: { ...detalhe.conclusao, concluidaPor: "x" } })).toBe(false);
  expect(isDetalhe({ ...detalhe, retirada: { ...detalhe.retirada, entreguePor: "x" } })).toBe(false);
  expect(isDetalhe({ ...detalhe, recibo: { versao: 0, conteudo: {}, geradoEm: now } })).toBe(false);
  expect(isDetalhe({ ...detalhe, conclusao: undefined })).toBe(false);
  expect(isDetalhe({ ...detalhe, garantia: undefined })).toBe(false);
  expect(isDetalhe({ ...detalhe, retirada: undefined })).toBe(false);
  expect(isDetalhe({ ...detalhe, recibo: undefined })).toBe(false);
});
test("formata data de documento no fuso de São Paulo", () => {
  expect(formatarDataDocumento("2026-11-16T12:00:00.000Z")).toBe("16/11/2026 09:00");
  expect(formatarDataDocumento(new Date("2026-11-16T12:00:00.000Z"))).toBe("16/11/2026 09:00");
  expect(formatarDataDocumento("data inválida")).toBe("Data indisponível");
});
