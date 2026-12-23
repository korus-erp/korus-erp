import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { OsParts } from "./os-parts";
import { OsOperations } from "./os-operations";
import { OsRequestError } from "../services/os-http";
import type { Detalhe } from "../model/os";
const mocks = vi.hoisted(() => ({ listarPecas: vi.fn(), locaisRequest: vi.fn(), listarUnidades: vi.fn(), consultarUnidade: vi.fn(), executarComando: vi.fn(), consultarPagamentos: vi.fn() }));
vi.mock("../services/os-http", async original => ({ ...await original<typeof import("../services/os-http")>(), listarPecas: mocks.listarPecas, consultarPagamentos: mocks.consultarPagamentos }));
vi.mock("../services/operacao-http", () => ({ executarComando: mocks.executarComando, listarCaixasAbertos: async () => [] }));
vi.mock("@/features/empresa/locais/services/locais-http", () => ({ locaisRequest: mocks.locaisRequest }));
vi.mock("@/features/empresa/produtos/services/catalogo-actions-service", () => ({ listarUnidades: mocks.listarUnidades, consultarUnidade: mocks.consultarUnidade }));
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const data: Detalhe = { id: osId, empresaId: osId, filialId: filial, tecnicoUsuarioId: osId, situacao: "EM_EXECUCAO", motivoEncerramento: null, criadaEm: "2026-11-17T12:00:00Z", atualizadaEm: "2026-11-17T12:00:00Z", cliente: { nome: "Ana", cpf: "52998224725", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] }, defeitoRelatado: "Tela", checklistEstruturaVersao: 1, checklist: [], custodia: [{ tipo: "RECEBIMENTO_FILIAL", observacao: null, ocorridoEm: "2026-11-17T12:00:00Z" }], conclusao: null, garantia: null, retirada: null, recibo: null, propostas: [], recibos: [], propostaVigente: { id: osId, osId, numeroVersao: 2, situacao: "AUTORIZADA", tipo: "PRECO_ACORDADO", diagnostico: "Tela", itens: [], valorTotal: "100.00", condicoes: null, criadaEm: "2026-11-17T12:00:00Z", terceirizacoes: [], condicoesGarantia: "90 dias para o serviço" } };
const usoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const estornoId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const ocorridoEm = "2026-11-17T12:00:00Z";
const historico = {
  itens: [{
    usoId, numeroVersao: 2, ocorridoEm, produtoNome: "Tela", localDescricao: "Balcão",
    quantidadeAplicada: 2, quantidadeEstornada: 3, quantidadeDevolvida: 1,
    quantidadeInapta: 1, quantidadePendente: 1,
    historico: { produtoId: osId, unidadesIds: [], totalEstornos: 1, estornos: [{
      id: estornoId, ocorridoEm, quantidade: 3, motivo: "Peça recuperada no reparo",
      unidadesIds: [], quantidadeDevolvida: 1, quantidadeInapta: 1, quantidadePendente: 1,
      totalConferencias: 2, conferencias: [
        { id: osId, ocorridoEm, quantidade: 1, condicao: "APTA", unidadesIds: [], localId: filial, observacao: null },
        { id: filial, ocorridoEm, quantidade: 1, condicao: "INAPTA", unidadesIds: [], localId: null, observacao: "Trinca fora do padrão" },
      ],
    }] },
  }],
  total: 1, pagina: 1, limite: 20, limiteHistorico: 100, resumo: { quantidadeAplicada: 2 },
};
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

test("mostra motivos, datas e destinação das conferências no histórico para o técnico", async () => {
  mocks.listarPecas.mockResolvedValue(historico);
  render(<OsParts data={data} filialId={filial} tecnico disabled={false} revision={0} preparar={vi.fn()} />);
  const lista = await screen.findByRole("list", { name: "Estornos de Tela" });
  expect(within(lista).getByText("Peça recuperada no reparo")).toBeTruthy();
  expect(within(lista).getByText("Trinca fora do padrão")).toBeTruthy();
  expect(within(lista).getByText("Apta para reposição")).toBeTruthy();
  expect(within(lista).getByText("Inapta para reposição")).toBeTruthy();
  expect(within(lista).getAllByText(/17\/11\/2026/)).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Estornar peça" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Conferir peças estornadas" })).toBeNull();
});

test("a ficha muda no breakpoint e mantém os detalhes e comandos da peça em um único lugar", async () => {
  let mobile = false;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 1279px)" && mobile,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  mocks.listarPecas.mockResolvedValue(historico);
  render(<OsParts data={data} filialId={filial} administrador tecnico disabled={false} revision={0} preparar={vi.fn()} />);
  await screen.findByText("Tela · Balcão");
  await waitFor(() => expect(listeners.size).toBeGreaterThan(0));
  act(() => { mobile = true; listeners.forEach(listener => listener()); });
  expect(screen.getByRole("heading", { name: "Tela" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Inapta para reposição" })).toBeTruthy();
  expect(screen.getByText("Trinca fora do padrão").parentElement?.classList.contains("col-span-2")).toBe(true);
  expect(screen.getAllByRole("button", { name: "Estornar peça" })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: "Conferir peças estornadas" })).toHaveLength(1);
});

test("prepara estorno por quantidade e confere o saldo pendente com a destinação adequada", async () => {
  mocks.listarPecas.mockResolvedValue(historico);
  mocks.locaisRequest.mockResolvedValue({ itens: [{ id: filial, descricao: "Prateleira", ativo: true }, { id: osId, descricao: "Desativado", ativo: false }], total: 2, pagina: 1, limite: 100 });
  const preparar = vi.fn();
  render(<OsParts data={data} filialId={filial} administrador tecnico disabled={false} revision={0} preparar={preparar} />);
  fireEvent.click(await screen.findByRole("button", { name: "Estornar peça" }));
  fireEvent.change(screen.getByLabelText("Quantidade a estornar"), { target: { value: "2" } });
  const motivo = screen.getByLabelText("Motivo do estorno");
  fireEvent.change(motivo, { target: { value: "  Peça apontada por engano  " } });
  fireEvent.click(screen.getByRole("button", { name: "Revisar estorno" }));
  expect(preparar.mock.calls[0][0]).toEqual({ tipo: "estorno-peca", referenciaId: usoId, input: { quantidade: 2, motivo: "Peça apontada por engano", chaveIdempotencia: expect.stringMatching(/^[\da-f-]{36}$/) } });

  fireEvent.click(screen.getByRole("button", { name: "Conferir peças estornadas" }));
  await screen.findByRole("option", { name: "Prateleira" });
  expect(screen.queryByRole("option", { name: "Desativado" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Local de reposição"), { target: { value: filial } });
  fireEvent.click(screen.getByRole("button", { name: "Revisar conferência" }));
  expect(preparar.mock.calls[1][0]).toMatchObject({ tipo: "conferencia-peca", referenciaId: estornoId, input: { condicao: "APTA", quantidade: 1, localId: filial } });

  fireEvent.change(screen.getByLabelText("Condição da peça"), { target: { value: "INAPTA" } });
  const revisar = screen.getByRole("button", { name: "Revisar conferência" });
  expect((revisar as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Justificativa da destinação"), { target: { value: "Separada para descarte" } });
  fireEvent.click(revisar);
  expect(preparar.mock.calls[2][0]).toEqual({ tipo: "conferencia-peca", referenciaId: estornoId, input: { condicao: "INAPTA", quantidade: 1, observacao: "Separada para descarte", chaveIdempotencia: expect.any(String) } });
});

test("estorna e confere somente as unidades físicas ainda elegíveis, identificadas por IMEI", async () => {
  const [peca] = historico.itens;
  const [estorno] = peca.historico.estornos;
  const unidades = [osId, filial, usoId, estornoId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"];
  const imeis = ["490154203237518", "490154203237527", "490154203237536", "490154203237545", "490154203237554"];
  mocks.consultarUnidade.mockImplementation(async (_empresa, _filial, id) => ({ id, produtoId: osId, imeis: [imeis[unidades.indexOf(id)]] }));
  mocks.listarPecas.mockResolvedValue({ ...historico, itens: [{ ...peca, historico: {
    ...peca.historico, unidadesIds: unidades, estornos: [{
      ...estorno, unidadesIds: unidades.slice(0, 3), conferencias: estorno.conferencias.map((item, index) => ({ ...item, unidadesIds: [unidades[index]] })),
    }],
  } }] });
  mocks.locaisRequest.mockResolvedValue({ itens: [], total: 0, pagina: 1, limite: 100 });
  const preparar = vi.fn();
  render(<OsParts data={data} filialId={filial} administrador tecnico disabled={false} revision={0} preparar={preparar} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Mais ações para Tela" }));
  await user.click(screen.getByRole("menuitem", { name: "Estornar peça" }));
  const unidade = await screen.findByRole("checkbox", { name: imeis[3] });
  expect(document.activeElement?.contains(unidade)).toBe(true);
  await user.click(screen.getByRole("button", { name: "Cancelar preenchimento" }));
  const estornar = screen.getByRole("button", { name: "Estornar peça" });
  expect(document.activeElement).toBe(estornar);
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("checkbox", { name: imeis[0] })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: imeis[3] }));
  fireEvent.change(screen.getByLabelText("Motivo do estorno"), { target: { value: "Peça retirada fisicamente" } });
  fireEvent.click(screen.getByRole("button", { name: "Revisar estorno" }));
  expect(preparar.mock.calls[0][0]).toMatchObject({ referenciaId: usoId, input: { quantidade: 1, unidadesIds: [unidades[3]] } });

  fireEvent.click(screen.getByRole("button", { name: "Conferir peças estornadas" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.click(screen.getByRole("checkbox", { name: imeis[2] }));
  fireEvent.change(screen.getByLabelText("Condição da peça"), { target: { value: "INAPTA" } });
  fireEvent.change(screen.getByLabelText("Justificativa da destinação"), { target: { value: "Teste físico reprovado" } });
  fireEvent.click(screen.getByRole("button", { name: "Revisar conferência" }));
  expect(preparar.mock.calls[1][0]).toMatchObject({ referenciaId: estornoId, input: { quantidade: 1, unidadesIds: [unidades[2]] } });
});

test.each(["PRONTA_PARA_RETIRADA", "ENCERRADA"] as const)("preserva o histórico em %s sem mostrar ações de correção", async situacao => {
  mocks.listarPecas.mockResolvedValue(historico);
  render(<OsParts data={{ ...data, situacao }} filialId={filial} administrador tecnico disabled={false} revision={0} preparar={vi.fn()} />);
  await screen.findByRole("list", { name: "Estornos de Tela" });
  expect(screen.queryByRole("button", { name: "Estornar peça" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Conferir peças estornadas" })).toBeNull();
});

test("mantém formulário após conflito e reenvia a mesma operação após resposta incerta", async () => {
  mocks.listarPecas.mockResolvedValue(historico);
  mocks.consultarPagamentos.mockResolvedValue({ pagamentos: [], valorTotal: "100.00", totalPago: "0.00", saldoRestante: "100.00" });
  mocks.executarComando.mockRejectedValueOnce(new OsRequestError("conflict")).mockRejectedValueOnce(new OsRequestError("unavailable")).mockResolvedValue(undefined);
  render(<OsOperations data={{ ...data, situacao: "AGUARDANDO_DECISAO", propostaVigente: { ...data.propostaVigente!, numeroVersao: 3, situacao: "AGUARDANDO_DECISAO" } }} filialId={filial} administrador usuarioId={osId} onRefresh={vi.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(await screen.findByRole("button", { name: "Conferir peças estornadas" }));
  fireEvent.change(screen.getByLabelText("Condição da peça"), { target: { value: "INAPTA" } });
  fireEvent.change(screen.getByLabelText("Justificativa da destinação"), { target: { value: "Separada para descarte" } });
  fireEvent.click(screen.getByRole("button", { name: "Revisar conferência" }));
  expect(within(screen.getByRole("dialog")).getByText(/Versão autorizada do uso: 2/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  fireEvent.click(await screen.findByRole("button", { name: "Atualizar acompanhamento" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "Revisar conferência" }).closest("fieldset") as HTMLFieldSetElement).disabled).toBe(false));
  expect((screen.getByLabelText("Justificativa da destinação") as HTMLTextAreaElement).value).toBe("Separada para descarte");
  fireEvent.click(screen.getByRole("button", { name: "Revisar conferência" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  fireEvent.click(await screen.findByRole("button", { name: "Reenviar a mesma operação" }));
  await screen.findByText(/operação registrada com sucesso/);
  expect(mocks.executarComando.mock.calls[2][2]).toEqual(mocks.executarComando.mock.calls[1][2]);
  expect(screen.queryByLabelText("Justificativa da destinação")).toBeNull();
});
test("seleciona produto e local reais e envia uso com versão e quantidade, sem baixa local", async () => {
  mocks.listarPecas.mockResolvedValue({ itens: [], total: 0, pagina: 1, limite: 20, resumo: { quantidadeAplicada: 0 } });
  mocks.locaisRequest.mockImplementation(async (_filial: string, recurso: string) => recurso === "produtos" ? { itens: [{ id: osId, nome: "Tela cadastrada", controleEstoque: "QUANTIDADE" }], total: 1, pagina: 1, limite: 20 } : recurso === "saldos" ? { itens: [{ localId: filial, produtoId: osId, produto: "Tela cadastrada", local: "Balcão", quantidade: 5, disponivel: 3, reservado: 2 }], total: 1, pagina: 1, limite: 100 } : { itens: [{ id: filial, descricao: "Balcão", ativo: true }], total: 1, pagina: 1, limite: 100 });
  const preparar = vi.fn();
  render(<OsParts data={data} filialId={filial} tecnico disabled={false} revision={0} preparar={preparar} />);
  fireEvent.click(screen.getByRole("button", { name: "Buscar peças cadastradas" }));
  await screen.findByRole("option", { name: "Tela cadastrada" });
  expect(mocks.locaisRequest.mock.calls[0][2]).toEqual({ pagina: "1", limite: "20" });
  fireEvent.change(screen.getByLabelText("Peça cadastrada"), { target: { value: osId } });
  await screen.findByRole("option", { name: "Balcão · disponível: 3" });
  fireEvent.change(screen.getByLabelText("Local de origem da peça"), { target: { value: filial } });
  fireEvent.change(screen.getByLabelText("Quantidade efetivamente utilizada"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Registrar uso real da peça" }));
  expect(preparar.mock.calls[0][0]).toMatchObject({ tipo: "pecas", input: { numeroVersao: 2, produtoId: osId, localId: filial, quantidade: 2 } });
  expect(mocks.listarPecas).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.getByText("Nenhuma peça utilizada nesta OS.")).toBeTruthy());
});
test("unidades físicas exigem seleção explícita do produto e local elegíveis", async () => {
  mocks.listarPecas.mockResolvedValue({ itens: [], total: 0, pagina: 1, limite: 20, resumo: { quantidadeAplicada: 0 } });
  mocks.locaisRequest.mockImplementation(async (_filial: string, recurso: string) => recurso === "produtos" ? { itens: [{ id: osId, nome: "Tela individualizada", controleEstoque: "UNIDADES" }], total: 1, pagina: 1, limite: 20 } : recurso === "saldos" ? { itens: [{ localId: filial, produtoId: osId, local: "Balcão", quantidade: 1, disponivel: 1, reservado: 0 }], total: 1, pagina: 1, limite: 100 } : { itens: [{ id: filial, descricao: "Balcão", ativo: true }], total: 1, pagina: 1, limite: 100 });
  mocks.listarUnidades.mockResolvedValue({ itens: [{ id: osId, imeis: ["490154203237518"], conferida: true, classificacaoAtual: "PROPRIO_LOJA", localAtualId: filial }, { id: filial, imeis: ["Outra unidade"], conferida: true, classificacaoAtual: "PROPRIO_TERCEIRO", localAtualId: null }], pagina: 1, limite: 20, total: 2 });
  const preparar = vi.fn();
  render(<OsParts data={data} filialId={filial} tecnico disabled={false} revision={0} preparar={preparar} />);
  fireEvent.click(screen.getByRole("button", { name: "Buscar peças cadastradas" }));
  await screen.findByRole("option", { name: "Tela individualizada" });
  fireEvent.change(screen.getByLabelText("Peça cadastrada"), { target: { value: osId } });
  await screen.findByRole("option", { name: "Balcão · disponível: 1" });
  fireEvent.change(screen.getByLabelText("Local de origem da peça"), { target: { value: filial } });
  const unidade = await screen.findByRole("checkbox", { name: "490154203237518" });
  expect(screen.queryByRole("checkbox", { name: "Outra unidade" })).toBeNull();
  expect((screen.getByRole("button", { name: "Registrar uso real da peça" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(unidade);
  fireEvent.click(screen.getByRole("button", { name: "Registrar uso real da peça" }));
  expect(preparar.mock.calls[0][0].input).toMatchObject({ quantidade: 1, unidadesIds: [osId], localId: filial });
});
