import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PosVendaDialog } from "./pos-venda-dialog";
import type { DetalheVenda } from "../model/historico";

const venda: DetalheVenda = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", caixaId: "caixa", vendedorId: "vendedor", criadaEm: "2026-12-16T12:00:00Z", concluidaEm: "2026-12-16T12:00:00Z", estado: "CONCLUIDA", versao: 4, expiraEm: null, cliente: null, subtotal: "99.80",
  itens: [{ id: "item", produtoId: "produto", nomeProduto: "Cabo USB-C", localId: "local", controleEstoque: "QUANTIDADE", quantidade: 2, precoUnitario: "49.90", unidadesIds: [], reservas: [] }],
  pagamentos: [{ id: "pagamento", ordem: 1, meio: "PIX", recebido: "99.80", liquido: "99.80", estornado: "0.00", remanescente: "99.80", parcelas: null }],
  rateios: [{ itemId: "item", ajusteRateado: "0.00", liquido: "99.80", devolvida: 0, remanescente: 2, valorDevolvido: "0.00", unidades: [] }], posVenda: [],
};
afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });

test("devolução exige inspeção e confirmação externa e repete corpo idêntico após falha incerta", async () => {
  const corpos: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes("/caixas")) return Response.json([{ id: "caixa-aberto", estado: "ABERTO", abertaEm: "2026-12-16T12:00:00Z" }]);
    if (url.includes("/locais")) return Response.json({ itens: [{ id: "local", descricao: "Balcão", ativo: true }], total: 1, limite: 100, pagina: 1 });
    corpos.push(JSON.parse(String(options?.body)));
    if (corpos.length === 1) throw new TypeError("Failed to fetch");
    return Response.json({ venda: { ...venda, versao: 5, estado: "DEVOLVIDA_PARCIAL" }, posVenda: { operacaoId: "operacao" }, repetida: true });
  }));
  const user = userEvent.setup();
  const onSuccess = vi.fn();
  const onClose = vi.fn();
  const view = render(<PosVendaDialog venda={venda} filialId="filial" usuarioId="usuario" modo="parcial" onClose={onClose} onSuccess={onSuccess} />);
  const dialog = within(await screen.findByRole("dialog"));
  await user.selectOptions(await dialog.findByLabelText("Caixa do estorno"), "caixa-aberto");
  await user.type(dialog.getByLabelText("Justificativa"), "Cliente devolveu um cabo");
  await user.clear(dialog.getByLabelText("Quantidade de Cabo USB-C"));
  await user.type(dialog.getByLabelText("Quantidade de Cabo USB-C"), "1");
  await user.selectOptions(dialog.getByLabelText("Inspeção de Cabo USB-C"), "APTO_REVENDA");
  await user.type(dialog.getByLabelText("Condição de Cabo USB-C"), "Íntegro");
  await user.type(dialog.getByLabelText("Destinação de Cabo USB-C"), "Revenda");
  await user.selectOptions(dialog.getByLabelText("Local de Cabo USB-C"), "local");
  await user.type(dialog.getByLabelText("Valor a estornar · PIX · 1"), "49,90");
  expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Revisar operação" }).disabled).toBe(true);
  await user.click(dialog.getByLabelText("Estorno externo confirmado · PIX · 1"));
  await user.click(dialog.getByRole("button", { name: "Revisar operação" }));
  await user.click(dialog.getByRole("button", { name: "Confirmar devolução" }));
  await dialog.findByText(/Resultado não confirmado/);
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(sessionStorage.length).toBe(1);
  view.unmount();
  render(<PosVendaDialog venda={venda} filialId="filial" usuarioId="usuario" modo="parcial" onClose={() => {}} onSuccess={onSuccess} />);
  const recuperacao = within(await screen.findByRole("dialog", { name: "Recuperar operação pendente" }));
  expect(recuperacao.getByRole<HTMLButtonElement>("button", { name: "Fechar" }).disabled).toBe(false);
  await user.click(recuperacao.getByRole("button", { name: "Consultar resultado da operação" }));
  expect(corpos).toHaveLength(2);
  expect(corpos[1]).toEqual(corpos[0]);
  expect(corpos[0]).toMatchObject({ versaoEsperada: 4, caixaId: "caixa-aberto", itens: [{ itemVendaId: "item", quantidade: 1, resultado: "APTO_REVENDA", localId: "local" }], estornos: [{ pagamentoOriginalId: "pagamento", valor: "49.90", confirmadoManualmente: true }] });
  expect(onSuccess).toHaveBeenCalledOnce();
  expect(sessionStorage.length).toBe(0);
});

function mockAuxiliares(corpos: { path: string; body: Record<string, unknown> }[]) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes("/caixas")) return Response.json([{ id: "caixa-aberto", estado: "ABERTO", abertaEm: "2026-12-16T12:00:00Z" }]);
    if (url.includes("/locais")) return Response.json({ itens: [{ id: "local", descricao: "Balcão", ativo: true }], total: 1, pagina: 1, limite: 100 });
    corpos.push({ path: url, body: JSON.parse(String(options?.body)) });
    return Response.json({ venda: { id: venda.id }, posVenda: { operacaoId: "op" } });
  }));
}

async function inspecionar(user: ReturnType<typeof userEvent.setup>, nome: string, apta: boolean) {
  await user.selectOptions(screen.getByLabelText("Inspeção de " + nome), apta ? "APTO_REVENDA" : "NAO_APTO_REVENDA");
  await user.type(screen.getByLabelText("Condição de " + nome), apta ? "Íntegro" : "Danificado");
  await user.type(screen.getByLabelText("Destinação de " + nome), apta ? "Revenda" : "Descarte autorizado");
  if (apta) await user.selectOptions(screen.getByLabelText("Local de " + nome), "local");
}

test("cancelamento integral separa quantidades aptas e inaptas no mesmo comando", async () => {
  const corpos: { path: string; body: Record<string, unknown> }[] = [];
  mockAuxiliares(corpos);
  const user = userEvent.setup();
  render(<PosVendaDialog venda={venda} filialId="filial" usuarioId="usuario" modo="cancelar" onClose={() => {}} onSuccess={() => {}} />);
  await user.selectOptions(await screen.findByLabelText("Caixa do estorno"), "caixa-aberto");
  await user.type(screen.getByLabelText("Justificativa"), "Compra duplicada");
  await user.click(screen.getByRole("button", { name: "Separar condição de Cabo USB-C" }));
  await inspecionar(user, "Cabo USB-C", true);
  await inspecionar(user, "Cabo USB-C · grupo 2", false);
  await user.type(screen.getByLabelText("Valor a estornar · PIX · 1"), "99,80");
  await user.click(screen.getByLabelText("Estorno externo confirmado · PIX · 1"));
  await user.click(screen.getByRole("button", { name: "Revisar operação" }));
  await user.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));
  expect(corpos[0].path).toContain("/cancelamento?");
  expect(corpos[0].body.destinacoes).toEqual([
    { itemVendaId: "item", quantidade: 1, resultado: "APTO_REVENDA", condicao: "Íntegro", destinacao: "Revenda", localId: "local" },
    { itemVendaId: "item", quantidade: 1, resultado: "NAO_APTO_REVENDA", condicao: "Danificado", destinacao: "Descarte autorizado" },
  ]);
});

test("devolução integral inspeciona cada unidade física individualmente", async () => {
  const corpos: { path: string; body: Record<string, unknown> }[] = [];
  mockAuxiliares(corpos);
  const individual: DetalheVenda = { ...venda, itens: [{ ...venda.itens[0], controleEstoque: "UNIDADES", unidadesIds: ["u1", "u2"] }], rateios: [{ ...venda.rateios![0], unidades: [{ unidadeId: "u1", liquido: "49.90" }, { unidadeId: "u2", liquido: "49.90" }] }] };
  const user = userEvent.setup();
  render(<PosVendaDialog venda={individual} filialId="filial" usuarioId="usuario" modo="integral" onClose={() => {}} onSuccess={() => {}} />);
  await user.selectOptions(await screen.findByLabelText("Caixa do estorno"), "caixa-aberto");
  await user.type(screen.getByLabelText("Justificativa"), "Devolução dos dois aparelhos");
  await inspecionar(user, "Cabo USB-C · unidade 1", true);
  await inspecionar(user, "Cabo USB-C · unidade 2", false);
  await user.type(screen.getByLabelText("Valor a estornar · PIX · 1"), "99,80");
  await user.click(screen.getByLabelText("Estorno externo confirmado · PIX · 1"));
  await user.click(screen.getByRole("button", { name: "Revisar operação" }));
  await user.click(screen.getByRole("button", { name: "Confirmar devolução" }));
  expect(corpos[0].body.itens).toMatchObject([{ unidadesIds: ["u1"], quantidade: 1, resultado: "APTO_REVENDA" }, { unidadesIds: ["u2"], quantidade: 1, resultado: "NAO_APTO_REVENDA" }]);
});

test("inspeção posterior de cancelamento resolve só a quantidade selecionada sem novo estorno", async () => {
  const corpos: { path: string; body: Record<string, unknown> }[] = [];
  mockAuxiliares(corpos);
  const origem = { id: "op", acao: "CANCELAR_CONCLUIDA", itens: [{ id: "retorno", itemVendaId: "item", unidadeId: null, quantidade: 2, pendente: 2, valor: "99.80", inspecoes: [] }] } as unknown as NonNullable<DetalheVenda["posVenda"]>[number];
  const cancelada: DetalheVenda = { ...venda, estado: "CANCELADA", rateios: [{ ...venda.rateios![0], remanescente: 0, devolvida: 2 }], posVenda: [origem] };
  const user = userEvent.setup();
  render(<PosVendaDialog venda={cancelada} filialId="filial" usuarioId="usuario" modo="inspecionar" origem={origem} onClose={() => {}} onSuccess={() => {}} />);
  await screen.findByLabelText("Quantidade de Cabo USB-C");
  await user.clear(screen.getByLabelText("Quantidade de Cabo USB-C"));
  await user.type(screen.getByLabelText("Quantidade de Cabo USB-C"), "1");
  await inspecionar(user, "Cabo USB-C", true);
  await user.click(screen.getByRole("button", { name: "Revisar operação" }));
  await user.click(screen.getByRole("button", { name: "Confirmar inspeção" }));
  expect(corpos[0].path).toContain("/cancelamento/inspecoes?");
  expect(corpos[0].body).not.toHaveProperty("estornos");
  expect(corpos[0].body).not.toHaveProperty("caixaId");
  expect(corpos[0].body.itens).toMatchObject([{ quantidade: 1, resultado: "APTO_REVENDA" }]);
});
