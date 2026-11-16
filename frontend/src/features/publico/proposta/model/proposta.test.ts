import { expect, test } from "vitest";
import { isPropostaPublica, isResultadoDecisao, tokenFromFragment } from "./proposta";

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const proposal = { propostaId: id, numeroVersao: 2, tipo: "ORCAMENTO", diagnostico: "Tela", itens: [{ descricao: "Tela", quantidade: 1, valorUnitario: "299.90" }], valorTotal: "299.90", condicoes: null, condicoesGarantia: "90 dias", terceirizacoes: [{ id, escopo: "Troca externa", prestadorAcordado: null }], expiraEm: "2026-11-18T12:00:00Z" };
test("aceita apenas um token opaco no fragmento", () => {
  const token = "a".repeat(43);
  expect(tokenFromFragment(`#token=${token}`)).toBe(token);
  expect(tokenFromFragment(`#token=${token}&token=${token}`)).toBeUndefined();
  expect(tokenFromFragment("#token=curto")).toBeUndefined();
  expect(tokenFromFragment("")).toBeUndefined();
});
test("valida projeção pública, versão e valores decimais", () => {
  expect(isPropostaPublica(proposal)).toBe(true);
  expect(isPropostaPublica({ ...proposal, numeroVersao: 0 })).toBe(false);
  expect(isPropostaPublica({ ...proposal, valorTotal: "1.234,00" })).toBe(false);
  expect(isPropostaPublica({ ...proposal, terceirizacoes: [{ ...proposal.terceirizacoes[0], id: "inválido" }] })).toBe(false);
  expect(isResultadoDecisao({ decisaoId: id, numeroVersao: 2, situacao: "AUTORIZADA", repetido: false })).toBe(true);
});
