import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { VendaDetalheScreen } from "./venda-detalhe-screen";

afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals(); });
test("detalhe operacional exibe snapshots e histórico sem ações administrativas", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("historico") ? {
    itens: [{ versao: 1, acao: "CONCLUIR_VENDA", ocorridoEm: "2026-12-16T12:00:00Z", atorUsuarioId: "ator" }], total: 1, pagina: 1, limite: 100,
  } : { id: "venda", caixaId: "caixa", criadaEm: "2026-12-16T12:00:00Z", concluidaEm: "2026-12-16T12:00:00Z", vendedor: { nome: "Ana" }, estado: "CONCLUIDA", versao: 4, cliente: null,
    itens: [{ id: "item", nomeProduto: "Nome histórico do cabo", localDescricao: "Depósito principal", quantidade: 2, precoUnitario: "49.90", unidadesIds: [] }], subtotal: "99.80", pagamentos: [], rateios: [{ itemId: "item", ajusteRateado: "0.00", liquido: "99.80", devolvida: 0 }], posVenda: [], troco: "0.00",
  })));
  render(<VendaDetalheScreen clientesHabilitados vendaId="venda" filialId="filial" usuarioId="usuario" filialNome="Centro" administrador={false} />);
  const itens = within(await screen.findByRole("table", { name: "Itens originais da venda" }));
  expect(itens.getByRole("columnheader", { name: "Local de origem" })).toBeTruthy();
  expect(itens.getByRole("cell", { name: "Depósito principal" })).toBeTruthy();
  expect(screen.getByText("Venda concluída")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Comprovante da venda" }));
  const comprovante = screen.getByRole("dialog", { name: "Comprovante da venda" });
  expect(await within(comprovante).findByText("SEM VALOR FISCAL")).toBeTruthy();
  expect(within(comprovante).getByRole("button", { name: "Imprimir" }).parentElement)
    .toBe(within(comprovante).getByRole("button", { name: "Voltar" }).parentElement);
  await userEvent.click(within(comprovante).getByRole("button", { name: "Voltar" }));
  expect(screen.queryByRole("button", { name: "Cancelar venda" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Devolução parcial" })).toBeNull();
});

test("recupera cancelamento terminal com resposta perdida mesmo sem inspeções pendentes", async () => {
  const comando = { path: "/venda/cancelamento", body: { chaveIdempotencia: "chave-original", versaoEsperada: 4, caixaId: "caixa", justificativa: "Compra duplicada", destinacoes: [], estornos: [] } };
  sessionStorage.setItem("korus:pos-venda:usuario:filial:venda", JSON.stringify(comando));
  const enviados: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method === "POST") { enviados.push(JSON.parse(String(options.body))); return Response.json({ venda: { id: "venda", estado: "CANCELADA" }, posVenda: { operacaoId: "operacao" }, repetida: true }); }
    if (url.includes("/caixas")) return Response.json([]);
    if (url.includes("/locais") || url.includes("/historico")) return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
    return Response.json({ id: "venda", caixaId: "caixa", criadaEm: "2026-12-16T12:00:00Z", concluidaEm: "2026-12-16T12:00:00Z", estado: "CANCELADA", versao: 5, itens: [], pagamentos: [], rateios: [], posVenda: [{ id: "operacao", acao: "CANCELAR_CONCLUIDA", ocorridoEm: "2026-12-16T12:00:00Z", caixaId: "caixa", justificativa: "Compra duplicada", total: "0.00", itens: [], estornos: [] }], subtotal: "0.00" });
  }));
  const user = userEvent.setup();
  render(<VendaDetalheScreen clientesHabilitados vendaId="venda" filialId="filial" usuarioId="usuario" filialNome="Centro" administrador />);
  await user.click(await screen.findByRole("button", { name: "Recuperar operação pendente" }));
  await user.click(screen.getByRole("button", { name: "Voltar ao detalhe" }));
  expect(enviados).toEqual([]);
  expect(sessionStorage.length).toBe(1);
  await user.click(screen.getByRole("button", { name: "Recuperar operação pendente" }));
  const dialog = within(screen.getByRole("dialog", { name: "Recuperar operação pendente" }));
  await user.click(dialog.getByRole("button", { name: "Consultar resultado da operação" }));
  await screen.findByText("Operação registrada. Venda, estoque e caixa serão consultados novamente.");
  expect(await within(screen.getByRole("dialog", { name: "Comprovante da operação" })).findByText("COMPROVANTE DE CANCELAMENTO")).toBeTruthy();
  expect(enviados).toEqual([comando.body]);
  expect(sessionStorage.length).toBe(0);
  await user.click(within(screen.getByRole("dialog", { name: "Comprovante da operação" })).getByRole("button", { name: "Voltar" }));
  await user.click(screen.getByRole("button", { name: "Ver comprovante de cancelamento 1" }));
  expect(await within(screen.getByRole("dialog", { name: "Comprovante da operação" })).findByText("COMPROVANTE DE CANCELAMENTO")).toBeTruthy();
  expect(enviados).toEqual([comando.body]);
});
