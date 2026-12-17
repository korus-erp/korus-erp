import { expect, test } from "vitest";
import { documentoPath, identificacaoHistoricaGarantia, isDocumentoTipo, isPagamentos, isPaginaPecas, nomePeca, pecasAplicadasDoRecibo, podeEmitirGarantia, reciboConclusao, reciboGarantia, reciboV1, type ConteudoRecibo, type PaginaPecas } from "./documentos";
import type { Detalhe, Recibo } from "./os";

const now = "2026-11-16T12:00:00.000Z";
const empresaId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const filialId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const usoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function detalhe(overrides: Partial<Detalhe> = {}): Detalhe {
  return {
    id: osId,
    empresaId,
    filialId,
    situacao: "ENCERRADA",
    motivoEncerramento: "REPARO_REALIZADO",
    criadaEm: now,
    atualizadaEm: now,
    cliente: { cpf: "52998224725", nome: "Ana", telefone: "11988887777" },
    aparelho: { marca: "Samsung", modelo: "A15", cor: "Azul", identificadores: [{ tipo: "IMEI", valor: "356789012345678" }] },
    defeitoRelatado: "Tela trincada",
    checklistEstruturaVersao: 1,
    checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }],
    custodia: [{ tipo: "RECEBIMENTO_FILIAL", observacao: null, ocorridoEm: now }],
    conclusao: { numeroVersao: 1, resultadoTecnico: "Tela trocada", condicaoFinal: "Funcionando", concluidaEm: now, concluidaPor: osId },
    garantia: { propostaId: osId, termos: "90 dias", inicioEm: now },
    retirada: { recebedorIdentificacao: "Ana", entregueEm: now, entreguePor: osId },
    recibo: { versao: 2, conteudo: { situacao: "ENCERRADA", conclusao: { pecasAplicadas: [{ usoId, produtoId: usoId, numeroVersao: 1, quantidadeAplicada: 1 }] }, retirada: { recebedorIdentificacao: "Ana", entregueEm: now }, garantia: { termos: "90 dias", inicioEm: now } }, geradoEm: now },
    propostas: [],
    propostaVigente: null,
    recibos: [
      { versao: 1, conteudo: { situacao: "RECEBIDA" }, geradoEm: now },
      { versao: 2, conteudo: { situacao: "ENCERRADA", conclusao: { pecasAplicadas: [{ usoId, produtoId: usoId, numeroVersao: 1, quantidadeAplicada: 1 }] }, retirada: { recebedorIdentificacao: "Ana", entregueEm: now }, garantia: { termos: "90 dias", inicioEm: now } }, geradoEm: now },
    ],
    ...overrides,
  };
}

const paginaPecas: PaginaPecas = {
  itens: [{ usoId, numeroVersao: 1, ocorridoEm: now, produtoNome: "Tela", localDescricao: "Prateleira", quantidadeAplicada: 1, quantidadeEstornada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }],
  resumo: { quantidadeUtilizada: 1, quantidadeEstornada: 0, quantidadeAplicada: 1, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 },
  total: 1,
  pagina: 1,
  limite: 20,
  limiteHistorico: 20,
};

test("reconhece os documentos e monta a rota", () => {
  expect(isDocumentoTipo("recebimento")).toBe(true);
  expect(isDocumentoTipo("evolucao")).toBe(true);
  expect(isDocumentoTipo("garantia")).toBe(true);
  expect(isDocumentoTipo("recibo")).toBe(false);
  expect(documentoPath(osId, "garantia")).toBe(`/documentos/ordens-servico/${osId}/garantia`);
});

test("valida os contratos projetados de peças e pagamentos", () => {
  expect(isPaginaPecas(paginaPecas)).toBe(true);
  expect(isPaginaPecas({ ...paginaPecas, itens: [{ id: "fake" }] })).toBe(false);
  const pagamentos = { pagamentos: [{ meio: "PIX", valor: "10.00", ocorridoEm: now }], valorTotal: "20.00", totalPago: "10.00", saldoRestante: "10.00" };
  expect(isPagamentos(pagamentos)).toBe(true);
  expect(isPagamentos({ ...pagamentos, valorTotal: null, saldoRestante: null, totalPago: "0.00" })).toBe(true);
  expect(isPagamentos({ ...pagamentos, pagamentos: [{ meio: "BOLETO", valor: "10.00", ocorridoEm: now }] })).toBe(false);
  expect(isPagamentos({ ...pagamentos, totalPago: "10,00" })).toBe(false);
  expect(isPagamentos({ ...pagamentos, pagamentos: [{ meio: "PIX", valor: "-1.00", ocorridoEm: now }] })).toBe(false);
});

test("valida unidades e local da conferência no histórico projetado", () => {
  const conferencia = { id: osId, ocorridoEm: now, quantidade: 1, unidadesIds: [filialId], condicao: "APTA", localId: filialId, observacao: null };
  const comConferencia = (valor: unknown) => ({ ...paginaPecas, itens: [{ ...paginaPecas.itens[0], historico: {
    produtoId: empresaId, unidadesIds: [filialId], totalEstornos: 1, estornos: [{
      id: usoId, ocorridoEm: now, motivo: "Peça recuperada", quantidade: 1, unidadesIds: [filialId],
      quantidadeDevolvida: 1, quantidadeInapta: 0, quantidadePendente: 0, totalConferencias: 1, conferencias: [valor],
    }],
  } }] });
  expect(isPaginaPecas(comConferencia(conferencia))).toBe(true);
  expect(isPaginaPecas(comConferencia({ ...conferencia, localId: null }))).toBe(false);
  expect(isPaginaPecas(comConferencia({ ...conferencia, unidadesIds: ["inválido"] }))).toBe(false);
});

test("aplica o gate da garantia e localiza o recibo final", () => {
  expect(podeEmitirGarantia(detalhe())).toBe(true);
  expect(podeEmitirGarantia(detalhe({ situacao: "PRONTA_PARA_RETIRADA" }))).toBe(false);
  expect(podeEmitirGarantia(detalhe({ motivoEncerramento: "ORCAMENTO_RECUSADO" }))).toBe(false);
  expect(podeEmitirGarantia(detalhe({ retirada: null }))).toBe(false);
  expect(podeEmitirGarantia(detalhe({ conclusao: null }))).toBe(false);
  expect(podeEmitirGarantia(detalhe({ garantia: { propostaId: osId, termos: null, inicioEm: null } }))).toBe(false);
  expect(reciboV1(detalhe())?.versao).toBe(1);
  expect(reciboGarantia(detalhe())?.versao).toBe(2);
  const foraDeOrdem = detalhe({ recibos: [...detalhe().recibos].reverse() });
  expect(reciboConclusao(foraDeOrdem)?.versao).toBe(2);
  expect(reciboGarantia(foraDeOrdem)?.versao).toBe(2);
  const semInicio = detalhe();
  semInicio.recibos[1].conteudo = { ...(semInicio.recibos[1].conteudo as object), garantia: { termos: "90 dias", inicioEm: null } };
  semInicio.recibo = semInicio.recibos[1];
  expect(reciboGarantia(semInicio)).toBeNull();
  expect(podeEmitirGarantia(semInicio)).toBe(false);
  const pronto = detalhe({ situacao: "PRONTA_PARA_RETIRADA", motivoEncerramento: null, garantia: { propostaId: osId, termos: null, inicioEm: null }, retirada: null, recibos: [{ versao: 1, conteudo: { situacao: "RECEBIDA" }, geradoEm: now }, { versao: 2, conteudo: { situacao: "PRONTA_PARA_RETIRADA", conclusao: { pecasAplicadas: [{ usoId, produtoId: usoId, numeroVersao: 1, quantidadeAplicada: 1 }] } }, geradoEm: now }] });
  expect(reciboConclusao(pronto)?.versao).toBe(2);
  expect(reciboGarantia(pronto)).toBeNull();
  expect(podeEmitirGarantia(pronto)).toBe(false);
  expect(pecasAplicadasDoRecibo(reciboConclusao(pronto))[0].quantidadeAplicada).toBe(1);
  expect(reciboGarantia(detalhe({ recibos: [{ versao: 1, conteudo: {}, geradoEm: now }] }))).toBeNull();
  expect(podeEmitirGarantia(detalhe({ recibos: [{ versao: 1, conteudo: {}, geradoEm: now }] }))).toBe(false);
  expect(pecasAplicadasDoRecibo(reciboGarantia(detalhe()))[0].quantidadeAplicada).toBe(1);
});

test("resolve nome e local atuais somente para peças do recibo", () => {
  expect(nomePeca(paginaPecas, usoId)).toEqual({ nome: "Tela", local: "Prateleira", ocorridoEm: now });
  expect(nomePeca(paginaPecas, osId).nome).toMatch(/não preservado/);
  expect(nomePeca(null, usoId).nome).toMatch(/não preservado/);
});

test("recupera cliente e aparelho ausentes do snapshot inicial sem misturar campos de pessoas ou aparelhos", () => {
  const clienteEntrada = { cpf: "52998224725", nome: "Cliente na entrada", telefone: "11988887777" };
  const aparelhoEntrada = { marca: "Samsung", modelo: "A15", cor: "Azul", identificadores: [{ tipo: "IMEI", valor: "356789012345678" }] };
  const identificar = (final: ConteudoRecibo, inicial: ConteudoRecibo = { cliente: clienteEntrada, aparelho: aparelhoEntrada }) => {
    const reciboFinal: Recibo = { versao: 2, conteudo: final, geradoEm: now };
    return identificacaoHistoricaGarantia(detalhe({
      cliente: { cpf: "11144477735", nome: "Cadastro atual", telefone: "11999990000" },
      aparelho: { marca: "Atual", modelo: "Atual", cor: null, identificadores: [] },
      recibos: [{ versao: 1, conteudo: inicial, geradoEm: now }, reciboFinal],
    }), reciboFinal);
  };

  const completo = identificar({ cliente: { cpf: "123", nome: "Cliente final", telefone: "456" }, aparelho: { marca: "Motorola", modelo: "G84", cor: null, identificadores: [] } });
  expect(completo.cliente?.nome).toBe("Cliente final");
  expect(completo.aparelho).toEqual({ marca: "Motorola", modelo: "G84", cor: null, identificadores: [] });
  expect(completo.dadosDaEntrada).toEqual([]);

  const semAparelho = identificar({ cliente: { cpf: "123", nome: "Cliente final", telefone: "456" } });
  expect(semAparelho.cliente?.nome).toBe("Cliente final");
  expect(semAparelho.aparelho).toEqual(aparelhoEntrada);
  expect(semAparelho.dadosDaEntrada).toEqual(["aparelho"]);

  const semCliente = identificar({ aparelho: { marca: "Motorola", modelo: "G84" } });
  expect(semCliente.cliente).toEqual(clienteEntrada);
  expect(semCliente.aparelho?.marca).toBe("Motorola");
  expect(semCliente.dadosDaEntrada).toEqual(["cliente"]);

  const parcial = identificar({ cliente: { nome: "Cliente final" }, aparelho: { modelo: "G84", cor: null } });
  expect(parcial.cliente).toEqual({ nome: "Cliente final" });
  expect(parcial.aparelho).toEqual({ modelo: "G84", cor: null });
  expect(parcial.dadosDaEntrada).toEqual([]);

  const ausente = identificar({}, {});
  expect(ausente.cliente).toBeUndefined();
  expect(ausente.aparelho).toBeUndefined();
  expect(ausente.dadosDaEntrada).toEqual([]);
});
