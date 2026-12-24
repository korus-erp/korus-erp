import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import NovaVendaPage from "@/app/app/vendas/nova/page";
import { ToastProvider } from "@/components/ui/toast";
import { ClientesScreen } from "@/features/empresa/clientes/components/clientes-screen";
import { PdvScreen } from "./pdv-screen";

const filialId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const empresaId = "11111111-1111-4111-8111-111111111111";
const caixa = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", estado: "ABERTO", abertaEm: "2026-12-08T12:00:00Z" };
const venda = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", caixaId: caixa.id, estado: "EM_ANDAMENTO",
  versao: 2, expiraEm: null, itens: [], subtotal: "0.00", cliente: null };

vi.mock("@/features/session/services/server-session", () => ({
  getServerSession: async () => ({ status: "authenticated", identity: {
    perfil: "OPERACIONAL", usuarioId: "marina", nome: "Marina", filialId, empresaId,
    capacidades: ["CLIENTES", "VENDAS_CAIXA"],
  } }),
}));
vi.mock("@/features/session/components/route-access", () => ({
  RouteAccess: ({ children }: { children: React.ReactNode }) => children,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

test.each(["marina","colega"])("B06 retoma apenas o próprio carrinho (%s) sem abrir nova venda", async vendedorId => {
  const fetch = vi.fn(async (url: string) => Response.json(url.includes("/pdv/" + venda.id)
    ? {...venda, vendedorId} : {itens:[], pagina:1, limite:20, total:0}));
  vi.stubGlobal("fetch", fetch);
  const pagina = await NovaVendaPage({searchParams:Promise.resolve({filialId,carrinho:venda.id})});
  render(<ToastProvider>{pagina}</ToastProvider>);
  if (vendedorId === "marina") expect(await screen.findByText("Lançar produto")).toBeTruthy();
  else expect(await screen.findByText(/Carrinho indisponível/)).toBeTruthy();
  expect(screen.queryByText("Iniciar atendimento")).toBeNull();
});

test("B06 conserva o nome do vendedor no pagamento retomado por administrador", async () => {
  const item = {id:"linha", produtoId:"cadeira", nomeProduto:"Cadeira", localId:"sala",
    controleEstoque:"QUANTIDADE", unidadesIds:[], reservas:[], quantidade:1, precoUnitario:"100.00"};
  vi.stubGlobal("fetch", vi.fn(async (url:string) => Response.json(url.includes("/pdv/" + venda.id)
    ? {...venda, subtotal:"100.00", itens:[item], vendedorId:"marina", vendedor:{nome:"Marina"}}
    : {itens:[]})));
  render(<ToastProvider><PdvScreen clientesHabilitados={false} filialId={filialId} usuarioId="ana"
    carrinho={venda.id} vendedor="Ana" administrador /></ToastProvider>);
  await userEvent.click(await screen.findByText("Ir para pagamento"));
  expect(screen.getByText(/Cliente não identificado · Marina/)).toBeTruthy();
});

test("B04 distingue cadeiras de origem e adicionais e oferece ações só para a linha extra", async () => {
  const item = { produtoId: "cadeira", localId: "sala", nomeProduto: "Cadeira",
    controleEstoque: "QUANTIDADE", unidadesIds: [], reservas: [{ estado: "ATIVA" }] };
  const itens = [
    { ...item, id: "proposta", localDescricao: "Salão", origem: "ORCAMENTO", quantidade: 2, precoUnitario: "200.00" },
    { ...item, id: "proposta2", localId: "deposito", localDescricao: "Depósito", origem: "ORCAMENTO", quantidade: 2, precoUnitario: "200.00" },
    { ...item, id: "extra", localDescricao: "Salão", origem: "ADICIONAL", quantidade: 2, precoUnitario: "250.00" },
  ];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    if (init?.method === "POST") return Response.json({ venda, repetida: false });
    return Response.json({ ...venda, subtotal: "1300.00", itens });
  }));
  const user = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados={false} filialId={filialId} vendedor="Marina" /></ToastProvider>);
  await user.selectOptions(await screen.findByLabelText("Caixa aberto"), caixa.id);
  await user.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  const propostas = await screen.findAllByText("Do orçamento");
  expect(propostas).toHaveLength(2);
  for (const [indice, rotulo] of propostas.entries()) {
    const linha = within(rotulo.closest<HTMLElement>("tr,li")!);
    expect(linha.queryByRole("button")).toBeNull();
    expect(linha.getByText(indice ? "Depósito" : "Salão")).toBeTruthy();
  }
  expect(screen.getByText(/cancele o atendimento e revise a proposta/i)).toBeTruthy();
  const extra = within(screen.getByText("Adicional").closest<HTMLElement>("tr,li")!);
  expect(extra.getByRole("button", { name: "Editar" })).toHaveProperty("disabled", false);
  await user.click(extra.getByRole("button", { name: "Mais ações para Cadeira" }));
  expect(screen.getByRole("menuitem", { name: "Remover" })).toBeTruthy();
});

test("revisar cliente repõe documento, nome e telefone informados", async () => {
  let vinculado = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    if (new URL(url, "http://localhost").pathname.endsWith("/cliente")) {
      vinculado = true; return Response.json({ venda, repetida: false });
    }
    if (init?.method === "POST") return Response.json({ venda, repetida: false });
    return Response.json({ ...venda, cliente: vinculado ? { id: "cliente", nome: "Ana", cpf: "***.***.***-25" } : null });
  }));
  const usuario = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados filialId={filialId} vendedor="Marina" /></ToastProvider>);
  await usuario.selectOptions(await screen.findByLabelText("Caixa aberto"), caixa.id);
  await usuario.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await usuario.click(await screen.findByRole("button", { name: "Identificar cliente" }));
  await usuario.type(screen.getByLabelText("CPF ou CNPJ"), "52998224725");
  await usuario.type(screen.getByLabelText("Nome ou razão social (opcional)"), "Ana");
  await usuario.type(screen.getByLabelText("Telefone (opcional)"), "11987654321");
  await usuario.click(screen.getByRole("button", { name: "Vincular cliente" }));
  await usuario.click(await screen.findByRole("button", { name: "Revisar cliente" }));
  expect(screen.getByLabelText<HTMLInputElement>("CPF ou CNPJ").value).toBe("52998224725");
  expect(screen.getByLabelText<HTMLInputElement>("Nome ou razão social (opcional)").value).toBe("Ana");
  expect(screen.getByLabelText<HTMLInputElement>("Telefone (opcional)").value.replace(/\D/g, "")).toBe("11987654321");
});

test("remoção incerta fica acessível diretamente e repete o mesmo comando", async () => {
  const item = { id: "item", produtoId: "produto", localId: "local", nomeProduto: "Cabo USB", quantidade: 1,
    precoUnitario: "10.00", controleEstoque: "QUANTIDADE", unidadesIds: [], reservas: [{ estado: "ATIVA" }] };
  const chaves: (string | null)[] = [];
  let responder: (resposta: Response) => void = () => {};
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    if (init?.method === "DELETE") {
      chaves.push(new Headers(init.headers).get("Idempotency-Key"));
      if (chaves.length === 1) return new Promise<Response>(resolve => { responder = resolve; });
      return Response.json({ venda, repetida: true });
    }
    if (init?.method === "POST") return Response.json({ venda, repetida: false });
    return Response.json(chaves.length < 2 ? { ...venda, subtotal: "10.00", itens: [item] } : venda);
  }));
  const user = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados={false} filialId={filialId} vendedor="Marina" /></ToastProvider>);
  await user.selectOptions(await screen.findByLabelText("Caixa aberto"), caixa.id);
  await user.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await user.click(await screen.findByRole("button", { name: "Mais ações para Cabo USB" }));
  await user.click(screen.getByRole("menuitem", { name: "Remover" }));

  const remover = await screen.findByRole("button", { name: "Remover" });
  expect(remover).toHaveProperty("disabled", true);
  expect(remover.getAttribute("aria-busy")).toBe("true");
  responder(Response.json({}, { status: 503 }));
  await waitFor(() => expect(remover).toHaveProperty("disabled", false));
  await user.click(remover);

  await screen.findByText("Carrinho vazio");
  expect(chaves).toEqual([expect.any(String), chaves[0]]);
});

test("cliente vindo da listagem fica pré-selecionado até a confirmação do vínculo", async () => {
  const cadastro = {
    id: "33333333-3333-4333-8333-333333333333",
    nome: "Maria da Silva", cpf: "52998224725", cnpj: null, bairro: null,
  };
  const vinculo = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/clientes")) return Response.json({ itens: [cadastro], total: 1, pagina: 1, limite: 20 });
    if (path.endsWith(`/clientes/${cadastro.id}`)) return Response.json(cadastro);
    if (path.endsWith("/pdv") && !init?.method) return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
    if (path.endsWith("/cliente")) {
      vinculo(JSON.parse(String(init?.body)));
      return Response.json({ venda: { ...venda, cliente: cadastro }, repetida: false });
    }
    if (init?.method === "POST") return Response.json({ venda, repetida: false });
    return Response.json({ ...venda, cliente: vinculo.mock.calls.length ? cadastro : null });
  }));
  const usuario = userEvent.setup();
  const lista = render(<ToastProvider><ClientesScreen
    empresaId={empresaId} filialId={filialId} initialQuery={{ busca: "", pagina: 1 }} vendasHabilitadas
  /></ToastProvider>);
  await usuario.click(await screen.findByRole("button", { name: "Mais ações para Maria da Silva" }));
  const destino = new URL(screen.getByRole<HTMLAnchorElement>("menuitem", { name: "Usar cliente no PDV" }).href);
  expect(destino.pathname).toBe("/app/vendas/nova");
  lista.unmount();
  window.history.replaceState(null, "", destino);
  const pdv = await NovaVendaPage({ searchParams: Promise.resolve(Object.fromEntries(destino.searchParams)) });
  render(<ToastProvider>{pdv}</ToastProvider>);

  expect((await screen.findByText("Vínculo pendente de confirmação.")).closest('[role="status"]')?.textContent)
    .toContain("Maria da Silva");
  await usuario.selectOptions(await screen.findByLabelText("Caixa aberto"), caixa.id);
  await usuario.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await usuario.click(await screen.findByRole("button", { name: "Vincular cliente selecionado" }));
  expect(vinculo).not.toHaveBeenCalled();
  expect(screen.getByLabelText<HTMLInputElement>("CPF ou CNPJ").value.replace(/\D/g, "")).toBe(cadastro.cpf);
  await usuario.click(screen.getByRole("button", { name: "Vincular cliente" }));
  await screen.findByRole("button", { name: "Revisar cliente" });
  expect(vinculo).toHaveBeenCalledWith(expect.objectContaining({ documento: "529.982.247-25" }));
  expect(screen.queryByText("Vínculo pendente de confirmação.")).toBeNull();
});

test("só volta à seleção de caixa após confirmação e repete cancelamento incerto com a mesma chave", async () => {
  const cancelamentos: { chaveIdempotencia: string; versaoEsperada: number }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/cancelamento")) {
      cancelamentos.push(JSON.parse(String(init?.body)));
      if (cancelamentos.length === 1) return Response.json({}, { status: 503 });
      return Response.json({ venda: { ...venda, estado: "CANCELADA" }, repetida: true });
    }
    if (init?.method === "POST") return Response.json({ venda, repetida: false }, { status: 201 });
    return Response.json(venda);
  }));

  const usuario = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados filialId={filialId} filialNome="Centro" vendedor="Marina" /></ToastProvider>);
  await usuario.selectOptions(await screen.findByRole("combobox", { name: "Caixa aberto" }), caixa.id);
  await usuario.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await usuario.click(await screen.findByRole("button", { name: "Cancelar atendimento" }));
  const dialogo = await screen.findByRole("dialog", { name: "Cancelar atendimento?" });
  await usuario.click(within(dialogo).getByRole("button", { name: "Confirmar cancelamento" }));
  expect((await within(dialogo).findByRole("alert")).textContent).toMatch(/Tente novamente/);
  expect(screen.queryByRole("heading", { name: "Selecionar caixa" })).toBeNull();

  await usuario.click(within(dialogo).getByRole("button", { name: "Confirmar cancelamento" }));
  const titulo = await screen.findByRole("heading", { name: "Selecionar caixa" });
  await waitFor(() => expect(document.activeElement).toBe(titulo));
  expect((await screen.findByRole<HTMLSelectElement>("combobox", { name: "Caixa aberto" })).value).toBe("");
  expect(cancelamentos).toEqual([
    { chaveIdempotencia: expect.any(String), versaoEsperada: 2 },
    { chaveIdempotencia: cancelamentos[0].chaveIdempotencia, versaoEsperada: 2 },
  ]);
});

test("inicia atendimento sem controles ou consultas cadastrais quando Clientes está desabilitado", async () => {
  const requisitar = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    return init?.method === "POST"
      ? Response.json({ venda, repetida: false }, { status: 201 })
      : Response.json(venda);
  });
  vi.stubGlobal("fetch", requisitar);
  const usuario = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados={false} filialId={filialId} vendedor="Marina" /></ToastProvider>);
  await usuario.selectOptions(await screen.findByLabelText("Caixa aberto"), caixa.id);
  await usuario.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await screen.findByRole("button", { name: "Cancelar atendimento" });
  expect(screen.queryByRole("button", { name: /identificar cliente|revisar cliente/i })).toBeNull();
  expect(requisitar.mock.calls.every(([url]) => !url.includes("cliente"))).toBe(true);
});
