import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OsOperations } from "./os-operations";
import { OsDetailScreen } from "./os-detail-screen";
import type { Detalhe } from "../model/os";
import type { ComandoOs } from "../model/operacao";

const filialId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const produtoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const unidadeA = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const unidadeB = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const instante = "2026-11-18T12:00:00Z";
const detalhe: Detalhe = {
  id: osId, empresaId: osId, filialId, tecnicoUsuarioId: osId,
  situacao: "EM_EXECUCAO", motivoEncerramento: null, criadaEm: instante, atualizadaEm: instante,
  cliente: { nome: "Ana", cpf: "52998224725", telefone: "11988887777" },
  aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] },
  defeitoRelatado: "Tela", checklistEstruturaVersao: 1, checklist: [], custodia: [],
  conclusao: null, garantia: null, retirada: null, recibo: null, propostas: [], recibos: [],
  propostaVigente: {
    id: osId, osId, numeroVersao: 2, situacao: "AUTORIZADA", tipo: "PRECO_ACORDADO",
    diagnostico: "Tela", itens: [], valorTotal: "100.00", condicoes: null,
    criadaEm: instante, terceirizacoes: [], condicoesGarantia: "90 dias para o serviço",
  },
};

function consultas(path: string) {
  if (path.endsWith("/pagamentos")) return Response.json({ pagamentos: [], valorTotal: "100.00", totalPago: "0.00", saldoRestante: "100.00" });
  if (path.endsWith("/pecas")) return Response.json({ itens: [], total: 0, pagina: 1, limite: 20, limiteHistorico: 20, resumo: { quantidadeUtilizada: 0, quantidadeAplicada: 0, quantidadeEstornada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 } });
  if (path === "/api/empresa/caixas") return Response.json([{ id: filialId, estado: "ABERTO", abertaEm: instante }]);
  if (path === "/api/empresa/locais/produtos") return Response.json({ itens: [{ id: produtoId, nome: "Tela individualizada", controleEstoque: "UNIDADES" }], total: 1, pagina: 1, limite: 20 });
  if (path === "/api/empresa/locais/saldos") return Response.json({ itens: [{ localId: filialId, produtoId, produto: "Tela individualizada", local: "Balcão", quantidade: 4, disponivel: 2, reservado: 2 }], total: 1, pagina: 1, limite: 100 });
  if (path === "/api/empresa/locais") return Response.json({ itens: [{ id: filialId, codigo: "BALCAO", descricao: "Balcão", ativo: true, protegido: false }], total: 1, pagina: 1, limite: 100 });
  throw new Error(`Consulta inesperada no teste: ${path}`);
}

beforeEach(() => vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test.each([false, true])("consumo confirmado libera seleção sem reenviar a unidade anterior (resposta incerta=%s)", async respostaIncerta => {
  const comandos: Extract<ComandoOs, { tipo: "pecas" }>["input"][] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, "http://localhost").pathname;
    if (init?.method === "POST" && path.endsWith("/pecas")) {
      const input = JSON.parse(String(init.body));
      comandos.push(input);
      if (respostaIncerta && comandos.length === 1) return Response.json({}, { status: 503 });
      return Response.json({ uso: { id: osId, osId, ...input }, repetido: false });
    }
    if (path.endsWith("/unidades-fisicas")) return Response.json({
      itens: (comandos.length ? [unidadeB] : [unidadeA, unidadeB]).map(id => ({ id, empresaId: osId, filialId, produtoId, imeis: [], createdAt: instante, conferida: true, classificacaoAtual: "PROPRIO_LOJA", localAtualId: filialId })),
      pagina: 1, limite: 20, total: comandos.length ? 1 : 2,
    });
    return consultas(path);
  }));
  render(<OsOperations data={detalhe} filialId={filialId} administrador usuarioId={osId} onRefresh={async () => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Buscar peças cadastradas" }));
  await screen.findByRole("option", { name: "Tela individualizada" });
  fireEvent.change(screen.getByLabelText("Peça cadastrada"), { target: { value: produtoId } });
  await screen.findByRole("option", { name: "Balcão · disponível: 2" });
  fireEvent.change(screen.getByLabelText("Local de origem da peça"), { target: { value: filialId } });
  fireEvent.click(await screen.findByRole("checkbox", { name: unidadeA }));
  fireEvent.click(screen.getByRole("button", { name: "Registrar uso real da peça" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  if (respostaIncerta) {
    const reenviar = await screen.findByRole("button", { name: "Reenviar a mesma operação" });
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: unidadeA }).checked).toBe(true);
    expect(screen.getByRole("checkbox", { name: unidadeA }).matches(":disabled")).toBe(true);
    fireEvent.click(reenviar);
    await waitFor(() => expect(comandos).toHaveLength(2));
    expect(comandos[1]).toEqual(comandos[0]);
  }
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: unidadeA })).toBeNull());
  fireEvent.click(screen.getByRole("checkbox", { name: unidadeB }));
  fireEvent.click(screen.getByRole("button", { name: "Registrar uso real da peça" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar operação" }));
  await waitFor(() => expect(comandos).toHaveLength(respostaIncerta ? 3 : 2));
  expect(comandos.at(-1)).toMatchObject({ quantidade: 1, unidadesIds: [unidadeB] });
});

test.each([
  { situacao: "PRONTA_PARA_RETIRADA", campo: "Identificação do recebedor", valor: "Ana, cliente", esperado: "Ana, cliente" },
  { situacao: "EM_EXECUCAO", campo: "Resultado técnico", valor: "Tela substituída", esperado: "Tela substituída" },
  { situacao: "EM_EXECUCAO", campo: "Valor recebido", valor: "R$ 20,00", esperado: "20,00" },
] as const)("preserva $campo após falha recuperável na atualização geral", async ({ situacao, campo, valor, esperado }) => {
  let consultasDetalhe = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url, "http://localhost").pathname;
    if (path === `/api/empresa/ordens-servico/${osId}`) {
      consultasDetalhe++;
      return consultasDetalhe === 2 ? Response.json({}, { status: 503 }) : Response.json({ ...detalhe, situacao });
    }
    return consultas(path);
  }));
  render(<OsDetailScreen osId={osId} filialId={filialId} administrador usuarioId={osId} />);
  const input = await screen.findByLabelText<HTMLInputElement>(campo);
  await waitFor(() => expect(input.matches(":disabled")).toBe(false));
  fireEvent.change(input, { target: { value: valor } });
  fireEvent.click(screen.getByRole("button", { name: "Atualizar detalhe" }));
  await screen.findByText("Falha ao consultar OS");
  expect(screen.getByLabelText<HTMLInputElement>(campo).value).toContain(esperado);
  expect(screen.getByLabelText(campo).matches(":disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  await waitFor(() => expect(screen.getByText("Ordem de serviço atualizada com sucesso.")).toBeTruthy());
  expect(screen.queryByText(/API|endpoint|payload|response/i)).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>(campo).value).toContain(esperado);
});

test.each([401, 403, 404])("remove o detalhe anterior quando a atualização retorna %s", async status => {
  let consultasDetalhe = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = new URL(url, "http://localhost").pathname;
    if (path === `/api/empresa/ordens-servico/${osId}`) {
      consultasDetalhe++;
      return consultasDetalhe === 1 ? Response.json({ ...detalhe, situacao: "PRONTA_PARA_RETIRADA" }) : Response.json({}, { status });
    }
    return consultas(path);
  }));
  render(<OsDetailScreen osId={osId} filialId={filialId} administrador usuarioId={osId} />);
  await screen.findByLabelText("Identificação do recebedor");
  fireEvent.click(screen.getByRole("button", { name: "Atualizar detalhe" }));
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("Identificação do recebedor")).toBeNull();
  expect(screen.queryByText(/Ana · CPF/)).toBeNull();
});
