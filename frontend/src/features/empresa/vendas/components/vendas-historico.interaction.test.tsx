import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { VendasHistorico } from "./vendas-historico";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });

test("envia o dia inteiro no mesmo fuso local em que o histórico mostra a venda", async () => {
  const requests: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    requests.push(url);
    return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
  }));
  window.history.replaceState({}, "", "/app/vendas?inicio=2026-12-16&fim=2026-12-16");
  render(<VendasHistorico clientesHabilitados filialId="filial" />);
  await screen.findByText("Nenhuma venda encontrada");
  const params = new URL(requests[0], window.location.origin).searchParams;
  expect(params.get("inicioEm")).toBe(new Date("2026-12-16T00:00:00").toISOString());
  expect(params.get("fimAntesDe")).toBe(new Date("2026-12-17T00:00:00").toISOString());
  expect(window.location.search).toContain("fim=2026-12-16");
  await userEvent.click(screen.getByRole("button", { name: "Limpar" }));
  await screen.findByText("Nenhuma venda encontrada");
  const consultaLimpa = new URL(requests.at(-1)!, window.location.origin).searchParams;
  expect(consultaLimpa.has("inicioEm")).toBe(false);
  expect(consultaLimpa.has("fimAntesDe")).toBe(false);
  expect(window.location.search).not.toContain("fim=");
});

test("histórico pesquisa CPF por POST e usa o cliente encontrado no filtro", async () => {
  const requests: { url: string; body?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    requests.push({ url, body: options?.body as string });
    if (url.includes("clientes/busca")) return Response.json({ cliente: { id: "cliente-encontrado" } });
    return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
  }));
  const user = userEvent.setup();
  render(<VendasHistorico clientesHabilitados filialId="filial" />);
  await screen.findByText("Nenhuma venda encontrada");
  await user.type(screen.getByLabelText("CPF ou CNPJ"), "52998224725");
  await user.click(screen.getByRole("button", { name: "Pesquisar" }));
  await screen.findByText("Nenhuma venda encontrada");
  expect(requests.some(r => r.body && JSON.parse(r.body).documento === "52998224725")).toBe(true);
  expect(requests.at(-1)?.url).toContain("clienteId=cliente-encontrado");
  expect(requests.every(r => !r.url.includes("52998224725"))).toBe(true);
});

test("ficha mobile preserva campos longos e alterna para tabela sem duplicar ações", async () => {
  let mobile = true;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", () => ({ matches: mobile, addEventListener: (_: string, fn: () => void) => listeners.add(fn), removeEventListener: (_: string, fn: () => void) => listeners.delete(fn) }));
  const nome = "Cliente com nome extenso para conferir a preservação integral do conteúdo";
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ total: 1, pagina: 1, limite: 20, itens: [{ id: "venda-12345678", criadaEm: "2026-12-16T12:00:00Z", estado: "CONCLUIDA", vendedor: { nome: "Ana" }, cliente: { nome, cpf: "529.982.247-25" }, totalLiquido: "89.80" }] })));
  render(<VendasHistorico clientesHabilitados filialId="filial" />);
  await screen.findByRole("heading", { name: "Venda 12345678" });
  expect(screen.getByText(nome)).toBeTruthy();
  expect(screen.getByText("529.982.247-25")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Vendas da filial" })).toBeTruthy();
  expect(screen.getAllByRole("link", { name: "Detalhes de Venda 12345678" })).toHaveLength(1);
  act(() => { mobile = false; listeners.forEach(fn => fn()); });
  expect(screen.getByRole("table", { name: "Vendas da filial" })).toBeTruthy();
  expect(screen.getAllByRole("link", { name: "Detalhes de Venda 12345678" })).toHaveLength(1);
  expect(screen.getByText(nome)).toBeTruthy();
});

test("resume todos os resultados do filtro e filtra pelo identificador selecionado do vendedor", async () => {
  const fetch = vi.fn<(url: string) => Promise<Response>>(async () => Response.json({
    total: 30, pagina: 1, limite: 20, resumo: { concluidas: 16, comDevolucao: 5, canceladas: 9 },
    vendedores: [{ id: "vendedor-1", nome: "Ana" }, { id: "vendedor-2", nome: "Bruno" }],
    itens: ["CONCLUIDA", "DEVOLVIDA_PARCIAL", "CANCELADA"].map((estado, index) => ({
      id: "venda-" + index, criadaEm: "2026-12-16T12:00:00Z", estado, cliente: null, totalLiquido: "10.00",
    })),
  }));
  vi.stubGlobal("fetch", fetch);
  render(<VendasHistorico clientesHabilitados filialId="filial" />);
  expect((await screen.findByText("Vendas exibidas")).parentElement?.textContent).toContain("30");
  await userEvent.selectOptions(screen.getByLabelText("Vendedor"), "vendedor-2");
  await userEvent.click(screen.getByRole("button", { name: "Pesquisar" }));
  expect(String(fetch.mock.calls.at(-1)?.[0])).toContain("vendedorId=vendedor-2");
});

test("ignora filtro cadastral salvo e mostra o histórico de vendas sem a coluna Cliente", async () => {
  window.history.replaceState(null, "", "/app/vendas?clienteId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  const requisitar = vi.fn(async () => Response.json({
    itens: [], total: 0, pagina: 1, limite: 20,
    resumo: { concluidas: 0, comDevolucao: 0, canceladas: 0 },
  }));
  vi.stubGlobal("fetch", requisitar);
  render(<VendasHistorico clientesHabilitados={false} filialId="filial" />);
  await screen.findByText("Nenhuma venda encontrada");
  expect(screen.queryByLabelText("CPF ou CNPJ")).toBeNull();
  expect(window.location.search).not.toContain("clienteId");
  expect(requisitar).toHaveBeenCalledTimes(1);
});
