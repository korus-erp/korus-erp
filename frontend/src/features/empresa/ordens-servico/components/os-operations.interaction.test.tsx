import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { OsOperations } from "./os-operations";
import { OsRequestError } from "../services/os-http";
import type { Pagamentos } from "../model/documentos";
import type { CaixaAberto } from "../model/operacao";
import type { Detalhe } from "../model/os";
const mocks = vi.hoisted(() => ({ executarComando: vi.fn(), listarCaixasAbertos: vi.fn(), consultarPagamentos: vi.fn(), listarPecas: vi.fn() }));
vi.mock("../services/operacao-http", async original => ({ ...await original<typeof import("../services/operacao-http")>(), executarComando: mocks.executarComando, listarCaixasAbertos: mocks.listarCaixasAbertos }));
vi.mock("../services/os-http", async original => ({ ...await original<typeof import("../services/os-http")>(), consultarPagamentos: mocks.consultarPagamentos, listarPecas: mocks.listarPecas }));
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const data: Detalhe = { id: osId, empresaId: osId, filialId: filial, tecnicoUsuarioId: osId, situacao: "AUTORIZADA", motivoEncerramento: null, criadaEm: "2026-11-17T12:00:00Z", atualizadaEm: "2026-11-17T12:00:00Z", cliente: { nome: "Ana", cpf: "52998224725", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] }, defeitoRelatado: "Tela", checklistEstruturaVersao: 1, checklist: [], custodia: [{ tipo: "RECEBIMENTO_FILIAL", observacao: null, ocorridoEm: "2026-11-17T12:00:00Z" }], conclusao: null, garantia: null, retirada: null, recibo: null, propostas: [], recibos: [], propostaVigente: { id: osId, osId, numeroVersao: 2, situacao: "AUTORIZADA", tipo: "PRECO_ACORDADO", diagnostico: "Tela", itens: [], valorTotal: "100.00", condicoes: null, criadaEm: "2026-11-17T12:00:00Z", terceirizacoes: [], condicoesGarantia: "90 dias para o serviço" } };
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function setup() {
  mocks.listarCaixasAbertos.mockResolvedValue([{ id: filial, estado: "ABERTO", abertaEm: "2026-11-17T12:00:00Z" }]);
  mocks.consultarPagamentos.mockResolvedValue({ pagamentos: [], valorTotal: "100.00", totalPago: "30.00", saldoRestante: "70.00" });
  mocks.listarPecas.mockResolvedValue({ itens: [], total: 0, pagina: 1, limite: 20, resumo: { quantidadeAplicada: 0 } });
}
test("apresenta abertura de retorno para OS encerrada com reparo", () => {
  setup();
  render(<OsOperations data={{ ...data, situacao: "ENCERRADA", motivoEncerramento: "REPARO_REALIZADO" }} filialId={filial} administrador={false} usuarioId={osId} onRefresh={vi.fn()} />);
  expect(screen.getByRole("link", { name: "Abrir retorno em garantia" }).getAttribute("href")).toBe(`/app/ordens-servico/nova?filialId=${filial}&origemGarantia=${osId}`);
});

test("início de execução exige confirmação e bloqueia clique duplo", async () => {
  setup(); let resolve!: () => void;
  mocks.executarComando.mockImplementation(() => new Promise<void>(yes => { resolve = yes; }));
  const refresh = vi.fn().mockResolvedValue(undefined);
  render(<OsOperations data={data} filialId={filial} administrador={false} usuarioId={osId} onRefresh={refresh} />);
  fireEvent.click(screen.getByRole("button", { name: "Iniciar execução" }));
  expect(mocks.executarComando).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  expect(mocks.executarComando).toHaveBeenCalledTimes(1);
  expect(mocks.executarComando.mock.calls[0][2]).toEqual({ tipo: "execucao/iniciar", input: {} });
  resolve(); await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
});
test("pagamento preserva caixa, valor e chave após falha incerta, sem somar saldo", async () => {
  setup(); mocks.executarComando.mockRejectedValueOnce(new OsRequestError("unavailable")).mockResolvedValue(undefined);
  render(<OsOperations data={data} filialId={filial} administrador={false} usuarioId={osId} onRefresh={vi.fn().mockResolvedValue(undefined)} />);
  await screen.findByText(/Recebido líquido/);
  expect(screen.getByText(/Recebido líquido/).textContent).toContain("30,00");
  fireEvent.change(screen.getByLabelText("Caixa para este recebimento"), { target: { value: filial } });
  fireEvent.change(screen.getByLabelText("Valor recebido"), { target: { value: "R$ 20,00" } });
  fireEvent.click(screen.getByRole("button", { name: "Registrar recebimento" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  await screen.findByRole("button", { name: "Reenviar a mesma operação" });
  expect((screen.getByLabelText("Valor recebido") as HTMLInputElement).value).toContain("20,00");
  fireEvent.click(screen.getByRole("button", { name: "Reenviar a mesma operação" }));
  await waitFor(() => expect(mocks.executarComando).toHaveBeenCalledTimes(2));
  expect(mocks.executarComando.mock.calls[0][2]).toEqual(mocks.executarComando.mock.calls[1][2]);
  expect(mocks.executarComando.mock.calls[0][2].input).toMatchObject({ caixaId: filial, numeroVersao: 2, valor: "20.00" });
});
test("pagamento confirmado aguarda o saldo atualizado antes de liberar outro recebimento", async () => {
  setup();
  mocks.executarComando.mockResolvedValue(undefined);
  render(<OsOperations data={data} filialId={filial} administrador usuarioId={osId} onRefresh={vi.fn().mockResolvedValue(undefined)} />);

  await screen.findByText("Saldo a receber: R$ 70,00");
  await waitFor(() => expect(screen.getByRole("button", { name: "Registrar recebimento" }).matches(":disabled")).toBe(false));
  let concluirConsulta!: (result: Pagamentos) => void;
  let concluirCaixas!: (result: CaixaAberto[]) => void;
  mocks.consultarPagamentos.mockImplementation(() => new Promise(resolve => { concluirConsulta = resolve; }));
  mocks.listarCaixasAbertos.mockImplementation(() => new Promise(resolve => { concluirCaixas = resolve; }));
  fireEvent.change(screen.getByLabelText("Caixa para este recebimento"), { target: { value: filial } });
  fireEvent.change(screen.getByLabelText("Valor recebido"), { target: { value: "R$ 20,00" } });
  fireEvent.click(screen.getByRole("button", { name: "Registrar recebimento" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));

  await screen.findByText("Carregando recebimentos…");
  expect(screen.queryByText("Saldo a receber: R$ 70,00")).toBeNull();
  const registrar = screen.getByRole("button", { name: "Registrar recebimento" });
  expect(registrar.matches(":disabled")).toBe(true);
  expect((screen.getByLabelText("Valor recebido") as HTMLInputElement).value).toBe("");

  concluirConsulta({ pagamentos: [], valorTotal: "100.00", totalPago: "50.00", saldoRestante: "50.00" });
  await screen.findByText("Saldo a receber: R$ 50,00");
  expect(registrar.matches(":disabled")).toBe(true);
  concluirCaixas([{ id: filial, estado: "ABERTO", abertaEm: "2026-11-17T12:00:00Z" }]);
  await waitFor(() => expect(registrar.matches(":disabled")).toBe(false));
});
test("não atribuído vê bloqueio técnico; recusa permite retirada sem reparo ou pagamento", async () => {
  setup();
  const view = render(<OsOperations data={data} filialId={filial} administrador={false} usuarioId={filial} onRefresh={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Iniciar execução" })).toBeNull();
  expect(screen.getByText(/Somente o técnico atribuído ou administrador/)).toBeTruthy();
  view.unmount();
  render(<OsOperations data={{ ...data, situacao: "RECUSADA_AGUARDANDO_RETIRADA", propostaVigente: { ...data.propostaVigente!, situacao: "RECUSADA" } }} filialId={filial} administrador={false} usuarioId={filial} onRefresh={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Iniciar execução" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Registrar recebimento" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Identificação do recebedor"), { target: { value: "Ana, cliente" } });
  fireEvent.click(screen.getByRole("button", { name: "Registrar retirada" }));
  expect(screen.getByRole("dialog").textContent).toContain("entrega após recusa e o encerramento da custódia");
});

test("retirada com dívida exige confirmação do administrador e justificativa", async () => {
  setup();
  mocks.executarComando.mockResolvedValue(undefined);
  mocks.consultarPagamentos.mockResolvedValue({ pagamentos: [], valorTotal: "100.00", totalPago: "30.00", saldoRestante: "70.00", valorADevolver: "0.00" });
  render(<OsOperations data={{ ...data, situacao: "PRONTA_PARA_RETIRADA" }} filialId={filial} administrador usuarioId={osId} onRefresh={vi.fn().mockResolvedValue(undefined)} />);
  const retirada = screen.getByRole("button", { name: "Registrar retirada" });
  await screen.findByText("Saldo a receber: R$ 70,00");
  expect(retirada.matches(":disabled")).toBe(true);
  fireEvent.click(screen.getByLabelText("Autorizar retirada excepcional com saldo pendente"));
  fireEvent.change(screen.getByLabelText("Justificativa da retirada excepcional"), { target: { value: "Pagamento posterior" } });
  fireEvent.change(screen.getByLabelText("Identificação do recebedor"), { target: { value: "Ana" } });
  fireEvent.click(retirada);
  expect(screen.getByRole("dialog").textContent).toContain("saldo integral continuará a receber");
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  await waitFor(() => expect(mocks.executarComando.mock.calls[0][2]).toMatchObject({ tipo: "retirada", input: { excecaoFinanceira: { confirmada: true, justificativa: "Pagamento posterior" } } }));
});

test("registra o consentimento expresso somente após confirmação e antes da avaliação", async () => {
  setup();
  mocks.executarComando.mockResolvedValue(undefined);
  const props = { filialId: filial, administrador: false, usuarioId: osId, onRefresh: vi.fn().mockResolvedValue(undefined) };
  const view = render(<OsOperations data={{ ...data, situacao: "RECEBIDA", propostaVigente: null }} {...props} />);
  fireEvent.change(screen.getByLabelText("Valor exato autorizado"), { target: { value: "3000" } });
  fireEvent.change(screen.getByLabelText("Cliente que autorizou"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("Texto apresentado ao cliente"), { target: { value: "R$ 30 somente na recusa" } });
  fireEvent.click(screen.getByRole("button", { name: "Registrar consentimento" }));
  expect(mocks.executarComando).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog").textContent).toContain("autorizou expressamente");
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  await waitFor(() => expect(mocks.executarComando.mock.calls[0][2]).toMatchObject({
    tipo: "financeiro/eventos", input: { tipo: "CONSENTIR_DIAGNOSTICO", confirmada: true, valor: "30.00", clienteIdentificacao: "Ana", textoApresentado: "R$ 30 somente na recusa" },
  }));
  view.rerender(<OsOperations data={{ ...data, situacao: "EM_DIAGNOSTICO", propostaVigente: null }} {...props} />);
  expect(screen.queryByRole("button", { name: "Registrar consentimento" })).toBeNull();
});

test("decisão de cobertura exige diagnóstico e é exibida somente ao administrador", async () => {
  setup();
  mocks.executarComando.mockResolvedValue(undefined);
  const retorno: Detalhe = { ...data, situacao: "EM_DIAGNOSTICO", propostaVigente: null, retornoGarantia: { origemId: filial, raizId: filial, entregante: "Ana", titularidadeDivergente: false, vigencia: "VENCIDA", decisao: null } };
  const props = { data: retorno, filialId: filial, usuarioId: osId, onRefresh: vi.fn().mockResolvedValue(undefined) };
  const view = render(<OsOperations {...props} administrador={false} />);
  expect(screen.queryByRole("button", { name: "Registrar cobertura" })).toBeNull();
  view.rerender(<OsOperations {...props} administrador />);
  fireEvent.change(screen.getByLabelText("Diagnóstico técnico"), { target: { value: "Defeito recorrente" } });
  fireEvent.change(screen.getByLabelText("Justificativa da análise"), { target: { value: "Serviço coberto" } });
  fireEvent.change(screen.getByLabelText("Serviços cobertos"), { target: { value: "Troca da tela" } });
  fireEvent.click(screen.getByRole("button", { name: "Registrar cobertura" }));
  expect(screen.getByRole("dialog").textContent).toContain("proposta de valor zero");
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  await waitFor(() => expect(mocks.executarComando.mock.calls[0][2]).toMatchObject({
    tipo: "garantia/decisao", input: { resultado: "COBERTA", diagnostico: "Defeito recorrente", justificativa: "Serviço coberto", servicosCobertos: "Troca da tela" },
  }));
});
test("terceirização usa o escopo da versão autorizada e retorno exige conferência", async () => {
  setup();
  const view = render(<OsOperations data={{ ...data, propostaVigente: { ...data.propostaVigente!, terceirizacoes: [{ id: filial, escopo: "Microssolda", prestadorAcordado: "Oficina Alfa" }] } }} filialId={filial} administrador usuarioId={osId} onRefresh={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Escopo externo autorizado"), { target: { value: filial } });
  fireEvent.change(screen.getByLabelText("Prestador responsável pela saída"), { target: { value: "Oficina Alfa" } });
  fireEvent.click(screen.getByRole("button", { name: "Registrar saída ao prestador" }));
  expect(screen.getByRole("dialog").textContent).toContain("Microssolda");
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  await waitFor(() => expect(mocks.executarComando).toHaveBeenCalled());
  expect(mocks.executarComando.mock.calls[0][2]).toEqual({ tipo: "custodia/saida-terceiro", input: { numeroVersao: 2, terceirizacaoId: filial, observacao: "Oficina Alfa" } });
  view.unmount();
  render(<OsOperations data={{ ...data, situacao: "EM_TERCEIRO" }} filialId={filial} administrador usuarioId={osId} onRefresh={vi.fn()} />);
  expect(screen.getByLabelText("Conferência do retorno").getAttribute("required")).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Concluir serviço" })).toBeNull();
});
test("falha na consulta depois de confirmação não reenvia a mutação", async () => {
  setup(); mocks.executarComando.mockResolvedValue(undefined);
  const refresh = vi.fn().mockRejectedValueOnce(new OsRequestError("unavailable")).mockResolvedValue(undefined);
  render(<OsOperations data={data} filialId={filial} administrador usuarioId={osId} onRefresh={refresh} />);
  fireEvent.click(screen.getByRole("button", { name: "Iniciar execução" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  await screen.findByText(/Operação confirmada. Não reenvie/);
  expect(screen.queryByRole("button", { name: "Reenviar a mesma operação" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Atualizar acompanhamento" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(mocks.executarComando).toHaveBeenCalledTimes(1);
});
test("caixa fechado ou ausência de caixa não vira pagamento simulado", async () => {
  setup(); mocks.listarCaixasAbertos.mockResolvedValue([]);
  render(<OsOperations data={data} filialId={filial} administrador usuarioId={osId} onRefresh={vi.fn()} />);
  await screen.findByText(/Nenhum caixa aberto nesta filial/);
  expect((screen.getByRole("button", { name: "Registrar recebimento" }) as HTMLButtonElement).disabled || !!screen.getByRole("button", { name: "Registrar recebimento" }).closest("fieldset[disabled]")).toBe(true);
  expect(mocks.executarComando).not.toHaveBeenCalled();
});
test("nova consulta geral renova recebimentos, caixas e peças sem apagar o valor preenchido", async () => {
  setup();
  const props = { filialId: filial, administrador: true, usuarioId: osId, onRefresh: vi.fn() };
  const view = render(<OsOperations data={data} {...props} />);
  await screen.findByText(/Recebido líquido/);
  fireEvent.change(screen.getByLabelText("Valor recebido"), { target: { value: "R$ 20,00" } });
  mocks.consultarPagamentos.mockResolvedValue({ pagamentos: [], valorTotal: "120.00", totalPago: "50.00", saldoRestante: "70.00" });
  view.rerender(<OsOperations data={{ ...data, atualizadaEm: "2026-11-17T13:00:00Z" }} {...props} />);
  await waitFor(() => expect(screen.getByText(/Recebido líquido/).textContent).toContain("50,00"));
  expect(mocks.listarPecas).toHaveBeenCalledTimes(2);
  expect(mocks.listarCaixasAbertos).toHaveBeenCalledTimes(2);
  expect((screen.getByLabelText("Valor recebido") as HTMLInputElement).value).toContain("20,00");
});
