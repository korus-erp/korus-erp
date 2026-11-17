import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OsDocumentoScreen } from "./os-documento-screen";
import { OsRequestError } from "../services/os-http";
import type { Detalhe } from "../model/os";

const mocks = vi.hoisted(() => ({ consultarOs: vi.fn(), consultarPagamentos: vi.fn(), listarPecasDocumento: vi.fn() }));
vi.mock("../services/os-http", async importOriginal => ({ ...await importOriginal<typeof import("../services/os-http")>(), ...mocks }));

const now = "2026-11-16T12:00:00.000Z";
const empresaId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const filialId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const usoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const usuarioId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const print = vi.fn();

function detalhe(overrides: Partial<Detalhe> = {}): Detalhe {
  return {
    id: osId, empresaId, filialId, situacao: "ENCERRADA", motivoEncerramento: "REPARO_REALIZADO", criadaEm: now, atualizadaEm: now,
    cliente: { cpf: "11144477735", nome: "Cliente Atual", telefone: "11999990000" },
    aparelho: { marca: "Motorola", modelo: "G84", cor: "Preto", identificadores: [{ tipo: "IMEI", valor: "111111111111111" }] },
    defeitoRelatado: "Defeito atual", checklistEstruturaVersao: 1, checklist: [{ item: "Atual", condicao: "Atual", observacao: null }],
    custodia: [{ tipo: "RECEBIMENTO_FILIAL", observacao: null, ocorridoEm: now }],
    conclusao: { numeroVersao: 1, resultadoTecnico: "Resultado atual", condicaoFinal: "Condição atual", concluidaEm: now, concluidaPor: usuarioId },
    garantia: { propostaId: osId, termos: "Termos atuais", inicioEm: now },
    retirada: { recebedorIdentificacao: "Recebedor Atual", entregueEm: now, entreguePor: usuarioId },
    recibo: { versao: 2, conteudo: { situacao: "ENCERRADA", cliente: { cpf: "52998224725", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: "A15", cor: "Azul", identificadores: [{ tipo: "IMEI", valor: "356789012345678" }] }, conclusao: { numeroVersao: 1, resultadoTecnico: "Tela trocada", condicaoFinal: "Funcionando", concluidaEm: now, pecasAplicadas: [{ usoId, produtoId: usoId, numeroVersao: 1, quantidadeAplicada: 1 }] }, retirada: { recebedorIdentificacao: "Ana", entregueEm: now }, garantia: { termos: "90 dias", inicioEm: now } }, geradoEm: now },
    propostas: [], propostaVigente: null,
    recibos: [
      { versao: 1, conteudo: { situacao: "RECEBIDA", cliente: { cpf: "52998224725", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: "A15", cor: "Azul", identificadores: [{ tipo: "IMEI", valor: "356789012345678" }] }, defeitoRelatado: "Tela trincada", checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }], custodiaAbertaEm: now }, geradoEm: now },
      { versao: 2, conteudo: { situacao: "ENCERRADA", cliente: { cpf: "52998224725", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: "A15", cor: "Azul", identificadores: [{ tipo: "IMEI", valor: "356789012345678" }] }, proposta: { numeroVersao: 1, tipo: "ORCAMENTO", valorTotal: "299.90", taxaDiagnostico: { valor: "50.00", autorizadaPreviamente: true } }, conclusao: { numeroVersao: 1, resultadoTecnico: "Tela trocada", condicaoFinal: "Funcionando", concluidaEm: now, pecasAplicadas: [{ usoId, produtoId: usoId, numeroVersao: 1, quantidadeAplicada: 1 }] }, retirada: { recebedorIdentificacao: "Ana", entregueEm: now }, garantia: { termos: "90 dias", inicioEm: now } }, geradoEm: now },
    ],
    ...overrides,
  };
}

const paginaPecas = { itens: [{ usoId, numeroVersao: 1, ocorridoEm: now, produtoNome: "Tela", localDescricao: "Prateleira", quantidadeAplicada: 1, quantidadeEstornada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }], resumo: { quantidadeUtilizada: 1, quantidadeEstornada: 0, quantidadeAplicada: 1, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }, total: 1, pagina: 1, limite: 100, limiteHistorico: 100, parcial: false };
const pagamentos = { pagamentos: [{ meio: "PIX", valor: "10.00", ocorridoEm: now }], valorTotal: "20.00", totalPago: "10.00", saldoRestante: "10.00" };

beforeEach(() => {
  Object.defineProperty(window, "print", { configurable: true, value: print });
  mocks.consultarOs.mockResolvedValue(detalhe());
  mocks.consultarPagamentos.mockResolvedValue(pagamentos);
  mocks.listarPecasDocumento.mockResolvedValue(paginaPecas);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function renderDocumento(documento: "recebimento" | "evolucao" | "garantia", value: Detalhe = detalhe()) {
  mocks.consultarOs.mockResolvedValueOnce(value);
  return render(<OsDocumentoScreen osId={osId} documento={documento} filialIdSessao={filialId} empresaNomeFantasia="Loja Exemplo" filiaisAtivas={[{ id: filialId, nome: "Matriz" }]} />);
}

test.each(["recebimento", "evolucao", "garantia"] as const)("%s identifica empresa e filial como dados cadastrais atuais", async (documento) => {
  renderDocumento(documento);
  await waitFor(() => expect(screen.getByText("Dados cadastrais atuais: Loja Exemplo · Matriz")).toBeTruthy());
  expect(screen.getByText("Documento não fiscal")).toBeTruthy();
  expect(screen.getByText("Korus")).toBeTruthy();
});

test("recebimento usa o snapshot v1 e não busca dados atuais de peças ou pagamentos", async () => {
  renderDocumento("recebimento");
  await waitFor(() => expect(screen.getByText("Comprovante de recebimento")).toBeTruthy());
  expect(screen.getByText(/O aparelho ficou sob responsabilidade do estabelecimento/)).toBeTruthy();
  expect(screen.getByText(/529\.982\.247-25/)).toBeTruthy();
  expect(screen.getByText(/356789012345678/)).toBeTruthy();
  expect(screen.queryByText("Cliente Atual")).toBeNull();
  expect(screen.queryByText(/111\.444\.777-35/)).toBeNull();
  expect(screen.queryByText(/111111111111111/)).toBeNull();
  expect(screen.queryByText(usuarioId)).toBeNull();
  expect(mocks.listarPecasDocumento).not.toHaveBeenCalled();
  expect(mocks.consultarPagamentos).not.toHaveBeenCalled();
});

test("recebimento falha fechado quando a versão 1 não existe", async () => {
  renderDocumento("recebimento", detalhe({ recibos: [{ versao: 2, conteudo: {}, geradoEm: now }] }));
  await waitFor(() => expect(screen.getByText("Comprovante de recebimento indisponível")).toBeTruthy());
  expect(screen.queryByText("Tela trincada")).toBeNull();
  expect(screen.queryByText("Cliente Atual")).toBeNull();
  expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(true);
});

test("recebimento não completa campos ausentes com o estado atual", async () => {
  renderDocumento("recebimento", detalhe({ recibos: [{ versao: 1, conteudo: { situacao: "RECEBIDA" }, geradoEm: now }] }));
  await waitFor(() => expect(screen.getByText(/Nome: Não registrado/)).toBeTruthy());
  expect(screen.queryByText("Cliente Atual")).toBeNull();
  expect(screen.queryByText(/111\.444\.777-35/)).toBeNull();
});

test("garantia fica indisponível antes da retirada e não imprime", async () => {
  renderDocumento("garantia", detalhe({ situacao: "PRONTA_PARA_RETIRADA", retirada: null, garantia: { propostaId: osId, termos: null, inicioEm: null } }));
  await waitFor(() => expect(screen.getByText("Recibo de garantia indisponível")).toBeTruthy());
  expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.listarPecasDocumento).not.toHaveBeenCalled();
});

test("garantia mostra termos nulos e imprime após carregar", async () => {
  const semTermos = detalhe({ garantia: { propostaId: osId, termos: "Termos atuais", inicioEm: now } });
  semTermos.recibos[1].conteudo = { ...(semTermos.recibos[1].conteudo as object), garantia: { termos: null, inicioEm: now } };
  semTermos.recibo = semTermos.recibos[1];
  renderDocumento("garantia", semTermos);
  await waitFor(() => expect(screen.getByText(/Condições específicas de garantia não informadas/)).toBeTruthy());
  expect(screen.getByText(/Permanecem preservados os direitos de garantia legal previstos na legislação aplicável/)).toBeTruthy();
  expect(screen.getByText(/Não há prazo ou cobertura contratual adicional registrados nesta Ordem de Serviço/)).toBeTruthy();
  expect(screen.queryByText("Termos atuais")).toBeNull();
  expect(screen.getByText(/529\.982\.247-25/)).toBeTruthy();
  expect(screen.getByText(/356789012345678/)).toBeTruthy();
  await waitFor(() => expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Imprimir" }));
  expect(print).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Pagamentos")).toBeNull();
  expect(screen.queryByText(usuarioId)).toBeNull();
});

test("garantia usa o aparelho do recibo de entrada quando falta no recibo final", async () => {
  const parcial = detalhe();
  const final = parcial.recibos[1].conteudo as Record<string, unknown>;
  delete final.aparelho;
  parcial.recibo = parcial.recibos[1];
  renderDocumento("garantia", parcial);
  await waitFor(() => expect(screen.getByText(/Dados ausentes nesta versão recuperados do recibo de entrada/)).toBeTruthy());
  expect(screen.getByText(/Samsung · A15/)).toBeTruthy();
  expect(screen.queryByText(/Motorola · G84/)).toBeNull();
});

test("garantia com termos informados não mostra aviso de ausência", async () => {
  renderDocumento("garantia");
  await waitFor(() => expect(screen.getByText(/Condições específicas:/)).toBeTruthy());
  expect(screen.getByText("90 dias")).toBeTruthy();
  expect(screen.queryByText(/Condições específicas de garantia não informadas/)).toBeNull();
});

test("garantia falha fechado quando o recibo final não existe", async () => {
  const semFinal = detalhe();
  semFinal.recibos = [semFinal.recibos[0]];
  semFinal.recibo = semFinal.recibos[0];
  renderDocumento("garantia", semFinal);
  await waitFor(() => expect(screen.getByText("Recibo de garantia indisponível")).toBeTruthy());
  expect(screen.queryByText("Cliente Atual")).toBeNull();
  expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(true);
});

test("evolução mostra versões, peças e pagamentos sem UUIDs internos", async () => {
  renderDocumento("evolucao");
  await waitFor(() => expect(screen.getByText("Versões do recibo")).toBeTruthy());
  await waitFor(() => expect(screen.getByText("Pagamentos")).toBeTruthy());
  expect(screen.getByText(/Versão 1 ·/)).toBeTruthy();
  expect(screen.getByText(/Versão 2 ·/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Voltar para a OS" }).getAttribute("href")).toBe(`/app/ordens-servico/${osId}?filialId=${filialId}`);
  expect(screen.getAllByText(/Recebimento:/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Taxa de diagnóstico:/)).toBeTruthy();
  expect(screen.queryByText("Versão registrada sem proposta, decisão, conclusão ou retirada.")).toBeNull();
  expect(screen.getByText("Tela")).toBeTruthy();
  expect(screen.getByText("Pix")).toBeTruthy();
  expect(screen.getAllByText("R$ 10,00").length).toBeGreaterThan(0);
  expect(screen.queryByText(usoId)).toBeNull();
  expect(screen.queryByText(usuarioId)).toBeNull();
  await waitFor(() => expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Imprimir" }));
  expect(print).toHaveBeenCalledTimes(1);
});

test("evolução avisa quando a relação de peças é parcial", async () => {
  mocks.listarPecasDocumento.mockResolvedValueOnce({ ...paginaPecas, total: 150, parcial: true });
  renderDocumento("evolucao");
  await waitFor(() => expect(screen.getByText(/Relação de peças parcial/)).toBeTruthy());
});

test("falha de pagamentos não derruba a evolução e não inventa zeros", async () => {
  mocks.consultarPagamentos.mockRejectedValueOnce(new OsRequestError("unavailable"));
  renderDocumento("evolucao");
  await waitFor(() => expect(screen.getByText("Pagamentos indisponíveis nesta visualização.")).toBeTruthy());
  expect(screen.getByText("Versões do recibo")).toBeTruthy();
  expect(screen.getByText("Tela")).toBeTruthy();
  expect(screen.queryByText("R$ 0,00")).toBeNull();
  await waitFor(() => expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(false));
});

test("falha de peças mantém as quantidades do recibo na evolução", async () => {
  mocks.listarPecasDocumento.mockRejectedValueOnce(new OsRequestError("unavailable"));
  renderDocumento("evolucao");
  await waitFor(() => expect(screen.getByText(/Nomes de peças indisponíveis; as quantidades abaixo vêm do recibo/)).toBeTruthy());
  expect(screen.getByText("Nome não preservado no recibo")).toBeTruthy();
  expect(screen.getByText("Pix")).toBeTruthy();
  await waitFor(() => expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(false));
});

test("falha de peças mantém as quantidades do recibo na garantia", async () => {
  mocks.listarPecasDocumento.mockRejectedValueOnce(new OsRequestError("unavailable"));
  renderDocumento("garantia");
  await waitFor(() => expect(screen.getByText(/Nomes de peças indisponíveis; as quantidades abaixo vêm do recibo/)).toBeTruthy());
  expect(screen.getByText("Nome não preservado no recibo")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Tentar carregar nomes novamente" }) as HTMLButtonElement)).toBeTruthy();
});

test("sessão expirada no documento não mantém dados nem habilita impressão", async () => {
  mocks.consultarOs.mockRejectedValueOnce(new OsRequestError("unauthenticated"));
  render(<OsDocumentoScreen osId={osId} documento="evolucao" filialIdSessao={filialId} empresaNomeFantasia="Loja Exemplo" filiaisAtivas={[]} />);
  await waitFor(() => expect(screen.getByText("Sua sessão expirou. Entre novamente.")).toBeTruthy());
  expect(screen.queryByText("Cliente Atual")).toBeNull();
  expect((screen.getByRole("button", { name: "Imprimir" }) as HTMLButtonElement).disabled).toBe(true);
});

test("erro de autorização usa mensagem genérica sem revelar a OS", async () => {
  mocks.consultarOs.mockRejectedValueOnce(new OsRequestError("forbidden"));
  render(<OsDocumentoScreen osId={osId} documento="evolucao" filialIdSessao={filialId} empresaNomeFantasia="Loja Exemplo" filiaisAtivas={[]} />);
  await waitFor(() => expect(screen.getByText("Documento indisponível")).toBeTruthy());
  expect(screen.queryByText("Acesso negado")).toBeNull();
  expect(screen.queryByText("Ordem de serviço não encontrada")).toBeNull();
});
