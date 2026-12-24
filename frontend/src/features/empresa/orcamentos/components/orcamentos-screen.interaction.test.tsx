import { fireEvent, act, render, screen, cleanup, waitFor, within } from "@testing-library/react";
import { ToastProvider } from "@/components/ui/toast";
import userEvent from "@testing-library/user-event";
import { vi, afterEach, test, expect } from "vitest";
import { OrcamentosScreen } from "./orcamentos-screen";

const empresaId = crypto.randomUUID(),
  filialId = crypto.randomUUID();
const produto = {
  produtoId: crypto.randomUUID(),
  nome: "Mesa",
  precoUnitario: "649.95",
  referencia: "b".repeat(64),
};
const salvo = {
  id: crypto.randomUUID(),
  numero: "ORC-000001",
  estado: "RASCUNHO",
  versao: 1,
  vendedor: "Maria",
  criadoEm: "2026-12-24T15:00:00Z",
  itens: [{ ...produto, quantidade: 1, total: "649.95" }],
  frete: "0.00",
  total: "649.95",
  subtotal: "649.95",
  observacoes: null,
};
const pagina = (itens: unknown[]) =>
  Response.json({ itens, pagina: 1, limite: 20, total: itens.length });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
test("no consolidado preserva filtros e página ao voltar do detalhe somente leitura", async () => {
  const user = userEvent.setup();
  const linha = { ...salvo, filial: "Matriz" };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([]))
    .mockResolvedValueOnce(
      Response.json({ itens: [linha], pagina: 1, limite: 20, total: 21 }),
    )
    .mockResolvedValueOnce(
      Response.json({ itens: [linha], pagina: 2, limite: 20, total: 21 }),
    )
    .mockResolvedValueOnce(Response.json(linha))
    .mockResolvedValueOnce(pagina([]));
  vi.stubGlobal("fetch", fetch);
  render(
    <OrcamentosScreen
      empresaId={empresaId}
      filialId={null}
      filiais={[{ id: filialId, nome: "Matriz" }]}
      clientesHabilitados
    />,
    { wrapper: ToastProvider },
  );
  await screen.findByText("Nenhum orçamento salvo");
  expect(screen.queryByText("Novo orçamento")).toBeNull();
  await user.selectOptions(screen.getByLabelText("Filial"), filialId);
  await user.type(
    screen.getByLabelText("CPF ou CNPJ do cliente"),
    "52998224725{Enter}",
  );
  await user.click(
    await screen.findByRole("button", { name: "Ir para a próxima página" }),
  );
  const [url, options] = fetch.mock.calls[2];
  expect(url).toBe(
    "/api/empresa/empresas/" + empresaId + "/orcamentos/pesquisar",
  );
  expect(JSON.parse(options.body)).toEqual({
    pagina: 2,
    filialId,
    documento: "52998224725",
  });
  await user.click(
    await screen.findByRole("button", { name: "Abrir ORC-000001" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).queryByText("Salvar rascunho")).toBeNull();
  await user.click(within(dialog).getByText("Voltar à lista"));
  expect(screen.getByText("Página 2 de 2")).toBeTruthy();
  expect(screen.getByDisplayValue("52998224725")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
  await screen.findByText("Nenhum orçamento salvo");
  expect(fetch.mock.calls[4][0]).toMatch(/orcamentos\?pagina=1$/);
  expect(screen.queryByDisplayValue("52998224725")).toBeNull();
});
test("consolida seleções, confirma saída e salva explicitamente sem enviar preços", async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([]))
    .mockResolvedValueOnce(pagina([produto]))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, {
    wrapper: ToastProvider,
  });
  await user.click(await screen.findByText("Novo orçamento"));
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  const adicionar = await screen.findByRole("button", {
    name: "Adicionar Mesa",
  });
  await user.click(adicionar);
  await user.click(adicionar);
  expect(screen.queryByText(/livres na filial|sem disponibilidade/i)).toBeNull();
  expect(screen.getAllByText("R$ 1.299,90").length).toBeGreaterThan(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  await user.keyboard("{Escape}");
  expect(screen.getByRole("alert").textContent).toMatch(/não foram salvas/);
  const continuar = screen.getByRole("button", { name: "Continuar editando" });
  expect(document.activeElement).toBe(continuar);
  await user.click(continuar);
  const url = location.href;
  act(() => {
    window.history.replaceState({}, "", "/app/dashboard");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(screen.getByRole("alert").textContent).toMatch(/não foram salvas/);
  expect(location.href).toBe(url);
  await user.click(screen.getByText("Salvar rascunho"));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
  const toast = within(screen.getByRole("region", { name: "Notificações" }));
  expect(await toast.findByText("ORC-000001 salvo")).toBeTruthy();
  expect(toast.getByText("Sucesso")).toBeTruthy();
  expect(JSON.parse(fetch.mock.calls[2][1].body).itens).toEqual([
    {
      produtoId: produto.produtoId,
      quantidade: 2,
      referencia: produto.referencia,
    },
  ]);
});

test("compara seis cadeiras com quatro livres e permite salvar a quantidade pedida", async () => {
  const user = userEvent.setup();
  const cadeira = { ...produto, nome: "Cadeira", saldoLivre: 4 };
  const esgotado = {
    ...produto,
    produtoId: crypto.randomUUID(),
    nome: "Banco",
    saldoLivre: 0,
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([]))
    .mockResolvedValueOnce(pagina([cadeira, esgotado]))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, {
    wrapper: ToastProvider,
  });

  await user.click(screen.getByRole("button", { name: "Novo orçamento" }));
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  await user.click(await screen.findByRole("button", { name: "Adicionar Cadeira" }));
  expect(screen.getByText(/Disponibilidade suficiente.*4 livres na filial/)).toBeTruthy();

  const quantidade = screen.getByRole("textbox", { name: "Quantidade de Cadeira" });
  await user.clear(quantidade);
  await user.type(quantidade, "6");
  expect(screen.getByText(/Disponibilidade parcial.*4 livres na filial/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Adicionar Banco" }));
  expect(screen.getByText(/Sem disponibilidade.*0 livres na filial/)).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  expect(await screen.findByText("ORC-000001 salvo")).toBeTruthy();
  expect(JSON.parse(fetch.mock.calls[2][1].body).itens).toEqual([
    { produtoId: cadeira.produtoId, quantidade: 6, referencia: cadeira.referencia },
    { produtoId: esgotado.produtoId, quantidade: 1, referencia: esgotado.referencia },
  ]);
});

test("distingue produto excluído do catálogo ao reabrir um orçamento", async () => {
  const user = userEvent.setup();
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json({
      ...salvo,
      itens: [{ ...salvo.itens[0], catalogoVigente: false }],
    }));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  expect(await screen.findByText("Produto excluído do catálogo")).toBeTruthy();
  expect(screen.queryByText(/sem disponibilidade/i)).toBeNull();
});

test("atualiza o saldo de uma linha existente ao consultar o produto novamente", async () => {
  const user = userEvent.setup();
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json({
      ...salvo,
      itens: [{ ...salvo.itens[0], quantidade: 6, catalogoVigente: true, saldoLivre: 4 }],
    }))
    .mockResolvedValueOnce(pagina([{ ...produto, precoUnitario: "750.00", saldoLivre: 6 }]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  expect(await screen.findByText(/Disponibilidade parcial.*4 livres na filial/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  expect(await screen.findByText(/Disponibilidade suficiente.*6 livres na filial/)).toBeTruthy();
  expect(screen.getByDisplayValue("6")).toBeTruthy();
  const proposta = screen.getByRole("table", { name: "Produtos da proposta" });
  expect(within(proposta).getByText("R$ 649,95")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Salvar rascunho" }).disabled).toBe(true);
});
test("mantém a entrada ao revisar uma edição concorrente", async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(Response.json({ code: "CONFLICT" }, { status: 409 }))
    .mockResolvedValueOnce(
      Response.json({ ...salvo, versao: 2, observacoes: "Outra versão" }),
    );
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(
    await screen.findByRole("button", { name: "Abrir ORC-000001" }),
  );
  await user.type(
    await screen.findByLabelText("Observações para o cliente"),
    "Meu texto",
  );
  await user.click(screen.getByText("Salvar rascunho"));
  await user.click(await screen.findByText("Revisar versão salva"));
  expect(await screen.findByText("Outra versão")).toBeTruthy();
  expect(screen.getByDisplayValue("Meu texto")).toBeTruthy();
  await user.click(screen.getByText("Substituir minha edição pela versão salva"));
  expect(screen.getByText(/Ao carregar a versão salva/)).toBeTruthy();
  expect(screen.getByDisplayValue("Meu texto")).toBeTruthy();
  await user.click(screen.getByText("Descartar e carregar versão salva"));
  expect(document.activeElement).toBe(screen.getByDisplayValue("Outra versão"));
});

const cadeira = { ...produto, produtoId: crypto.randomUUID(), nome: "Cadeira", precoUnitario: "200.00" };
const comparar = (p: typeof produto, precoUnitario: string | null, exigeExcecao = false) => ({
  produtoId: p.produtoId,
  capturadoEm: "2026-12-24T12:00:00.000Z",
  preservarAte: "2026-12-31T12:00:00.000Z",
  vigente: precoUnitario ? { precoUnitario, referencia: p.referencia } : null,
  exigeExcecao,
});

test("pré-seleciona os preços vigentes e permite combinar preservação em lote e escolha individual", async () => {
  const user = userEvent.setup();
  const detalhe = {
    ...salvo,
    itens: [...salvo.itens, { ...cadeira, quantidade: 1 }],
    conferenciaPrecos: {
      podeAutorizarExcecao: false,
      itens: [comparar(produto, "700.00"), comparar(cadeira, "150.00")],
    },
  };
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  const mesa = within(await screen.findByRole("group", { name: "Preço alterado de Mesa" }));
  const grupoCadeira = within(screen.getByRole("group", { name: "Preço alterado de Cadeira" }));
  expect((mesa.getByRole("radio", { name: /Preço vigente/ }) as HTMLInputElement).checked).toBe(true);
  expect((grupoCadeira.getByRole("radio", { name: /Preço vigente/ }) as HTMLInputElement).checked).toBe(true);
  await user.click(screen.getByRole("button", { name: "Preservar todos os preços anteriores elegíveis" }));
  expect((grupoCadeira.getByRole("radio", { name: /Preço anterior/ }) as HTMLInputElement).checked).toBe(true);
  await user.click(grupoCadeira.getByRole("radio", { name: /Preço vigente/ }));
  expect(screen.getAllByText("R$ 799,95")).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  expect(JSON.parse(fetch.mock.calls[2][1].body).itens).toEqual([
    { produtoId: produto.produtoId, quantidade: 1, referencia: produto.referencia, escolhaPreco: "ANTERIOR" },
    { produtoId: cadeira.produtoId, quantidade: 1, referencia: cadeira.referencia },
  ]);
});

test.each([false, true])("a exceção de preço vencido respeita a autorização exibida (%s)", async (administrador) => {
  const user = userEvent.setup();
  const detalhe = {
    ...salvo,
    itens: [...salvo.itens, { ...cadeira, quantidade: 1 }],
    conferenciaPrecos: {
      podeAutorizarExcecao: administrador,
      itens: [comparar(produto, "700.00", true), comparar(cadeira, null)],
    },
  };
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  expect(await screen.findByText(/Produto excluído. Remova ou substitua/)).toBeTruthy();
  const anterior = screen.getByRole<HTMLInputElement>("radio", { name: /Preço anterior/ });
  expect(anterior.disabled).toBe(!administrador);
  expect(screen.queryByText("Preservar todos os preços anteriores elegíveis")).toBeNull();
  if (administrador) {
    await user.click(anterior);
    const salvar = screen.getByRole<HTMLButtonElement>("button", { name: "Salvar rascunho" });
    expect(salvar.disabled).toBe(true);
    await user.type(screen.getByLabelText("Justificativa da exceção de preço"), "Condição negociada");
    await user.click(salvar);
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toMatchObject({
      justificativaPreco: "Condição negociada",
      itens: [{ escolhaPreco: "ANTERIOR" }, { produtoId: cadeira.produtoId }],
    });
  }
});

test("atualiza preços e saldos sem descartar quantidade ou observações", async () => {
  const user = userEvent.setup();
  const detalhe = (precoUnitario: string, referencia: string, saldoLivre: number) => ({
    ...salvo,
    itens: salvo.itens.map((item) => ({ ...item, saldoLivre, catalogoVigente: true })),
    conferenciaPrecos: {
      podeAutorizarExcecao: false,
      itens: [comparar({ ...produto, referencia }, precoUnitario)],
    },
  });
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(detalhe("700.00", produto.referencia, 2)))
    .mockResolvedValueOnce(pagina([{ ...cadeira, saldoLivre: 1 }]))
    .mockResolvedValueOnce(Response.json({ code: "CONFLICT" }, { status: 409 }))
    .mockResolvedValueOnce(Response.json(detalhe("750.00", "a".repeat(64), 0)))
    .mockResolvedValueOnce(pagina([{ ...cadeira, precoUnitario: "150.00", referencia: "d".repeat(64), saldoLivre: 3 }]))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  const quantidade = await screen.findByLabelText("Quantidade de Mesa");
  await user.clear(quantidade);
  await user.type(quantidade, "2");
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  const adicionar = await screen.findByRole("button", { name: "Adicionar Cadeira" });
  await user.click(adicionar);
  await user.click(adicionar);
  await user.type(screen.getByLabelText("Observações para o cliente"), "Meu texto");
  await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  await user.click(await screen.findByRole("button", { name: "Revisar versão salva" }));
  expect(await screen.findByRole("radio", { name: /750,00/ })).toBeTruthy();
  expect(screen.getByLabelText("Quantidade de Mesa").getAttribute("aria-describedby")).toBe(`disponibilidade-${produto.produtoId}`);
  expect(screen.getByText("Sem disponibilidade · 0 livres na filial")).toBeTruthy();
  expect(screen.getByText("Disponibilidade suficiente · 3 livres na filial")).toBeTruthy();
  expect(screen.getByDisplayValue("Meu texto")).toBeTruthy();
  expect(JSON.parse(fetch.mock.calls[5][1].body)).toEqual({ produtoIds: [cadeira.produtoId], limite: 100 });
  await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  expect(JSON.parse(fetch.mock.calls[6][1].body).itens).toMatchObject([
    { quantidade: 2, referencia: "a".repeat(64) },
    { produtoId: cadeira.produtoId, quantidade: 2, referencia: "d".repeat(64) },
  ]);
});

test("ao remover e incluir novamente um produto volta a selecionar o preço vigente", async () => {
  const user = userEvent.setup();
  const detalhe = {
    ...salvo,
    conferenciaPrecos: {
      podeAutorizarExcecao: false,
      itens: [comparar(produto, "700.00")],
    },
  };
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(pagina([{ ...produto, precoUnitario: "700.00" }]))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  await user.click(await screen.findByRole("radio", { name: /Preço anterior/ }));
  await user.click(screen.getByRole("button", { name: "Remover Mesa" }));
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  await user.click(await screen.findByRole("button", { name: "Adicionar Mesa" }));
  expect(screen.getByRole<HTMLInputElement>("radio", { name: /Preço vigente/ }).checked).toBe(true);
  await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  expect(JSON.parse(fetch.mock.calls[3][1].body).itens).toEqual([
    { produtoId: produto.produtoId, quantidade: 1, referencia: produto.referencia },
  ]);
});

test.each(["lista", "histórico"])("avisa no formulário antes de sair via %s", async (saida) => {
  const user = userEvent.setup();
  const origem = window.location.href;
  const estado = window.history.state;
  const destino = "/app/dashboard";
  if (saida === "histórico") {
    window.history.replaceState({}, "", destino);
    window.history.pushState(estado, "", origem);
  }
  const fetch = vi.fn().mockResolvedValueOnce(pagina([]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByText("Novo orçamento"));
  await user.type(screen.getByLabelText("Observações para o cliente"), "Minha edição");
  if (saida === "lista") {
    await user.click(screen.getByText("Voltar à lista"));
  } else {
    window.history.back();
  }
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(window.location.href).toBe(origem);
  expect(screen.getByDisplayValue("Minha edição")).toBeTruthy();
  await user.click(screen.getByText("Descartar e sair"));
  expect(screen.queryByRole("dialog")).toBeNull();
  if (saida === "histórico") {
    await waitFor(() => expect(window.location.pathname).toBe(destino));
    window.history.replaceState(estado, "", origem);
  }
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("preserva a ação e o nome longo na ficha mobile e na tabela", async () => {
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("matchMedia", () => media);
  const vendedor = "Maria ".repeat(18) + "Silva";
  const fetch = vi.fn().mockResolvedValueOnce(pagina([{ ...salvo, vendedor }]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  expect(await screen.findByRole("list", { name: "Orçamentos da filial" })).toBeTruthy();
  expect(screen.getByText(vendedor)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Abrir ORC-000001" })).toBeTruthy();
  await act(async () => {
    media.matches = false;
    media.dispatchEvent(new Event("change"));
  });
  expect(await screen.findByRole("table")).toBeTruthy();
  expect(screen.getByText(vendedor)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Abrir ORC-000001" })).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("volta à mesma página ao fechar o detalhe", async () => {
  const user = userEvent.setup();
  const registro = { ...salvo, numero: "ORC-000021" };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ itens: [registro], pagina: 1, total: 21, limite: 20 }))
    .mockResolvedValueOnce(Response.json({ itens: [salvo], pagina: 2, total: 21, limite: 20 }))
    .mockResolvedValueOnce(Response.json(salvo));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Ir para a próxima página" }));
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  await user.click(await screen.findByText("Voltar à lista"));
  expect(screen.getByText("Página 2 de 2")).toBeTruthy();
  expect(fetch.mock.calls[1][0]).toContain("?pagina=2");
});

test("cadastra após busca exata sem perder a proposta e envia somente o vínculo", async () => {
  const user = userEvent.setup();
  const id = crypto.randomUUID();
  const documento = "52998224725";
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(Response.json({ cliente: null }))
    .mockResolvedValueOnce(Response.json({ id, nome: null, cpf: documento }))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} clientesHabilitados />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  await user.type(await screen.findByLabelText("Observações para o cliente"), "Entrega");
  const frete = screen.getByLabelText(/Frete estimado/);
  await user.clear(frete);
  await user.type(frete, "10,00");
  await user.click(screen.getByText("Identificar cliente"));
  await user.type(screen.getByLabelText("CPF ou CNPJ"), documento + "{Enter}");
  expect(fetch.mock.calls[2][0]).toMatch(/clientes\/selecao$/);
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ documento });
  await user.click(await screen.findByText("Cadastrar cliente"));
  await user.click(screen.getByText("Cancelar"));
  await user.click(screen.getByText("Cadastrar cliente"));
  await user.click(screen.getByText("Salvar cliente"));
  expect(await screen.findByText(/Cliente identificado.*-25/)).toBeTruthy();
  await user.click(screen.getByText("Salvar rascunho"));
  const body = fetch.mock.calls[4][1].body;
  expect(body).not.toContain(documento);
  expect(JSON.parse(body)).toMatchObject({ clienteId: id, frete: "10.00", observacoes: "Entrega",
    itens: [{ produtoId: produto.produtoId, quantidade: 1 }] });
});

test("após duplicidade, permite repetir a busca pelo mesmo CPF e vincular o cadastro existente", async () => {
  const user = userEvent.setup();
  const cliente = { id: crypto.randomUUID(), nome: "Ana", documento: "***.***.***-25" };
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([]))
    .mockResolvedValueOnce(Response.json({ cliente: null }))
    .mockResolvedValueOnce(Response.json({}, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ cliente }));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} clientesHabilitados />);
  await user.click(await screen.findByText("Novo orçamento"));
  await user.click(screen.getByText("Identificar cliente"));
  await user.type(screen.getByLabelText("CPF ou CNPJ"), "52998224725{Enter}");
  await user.click(await screen.findByText("Cadastrar cliente"));
  await user.click(screen.getByText("Salvar cliente"));
  expect(await screen.findByText(/Já existe um cliente/)).toBeTruthy();
  await user.click(screen.getByText("Cancelar"));
  await user.click(screen.getByText("Localizar"));
  expect(fetch.mock.calls[3][1].body).toBe(fetch.mock.calls[1][1].body);
  await user.click(await screen.findByText("Vincular cliente"));
  expect(await screen.findByText(/Ana.*-25/)).toBeTruthy();
});

test("sem Clientes, informa a restrição e só remove o vínculo por ação explícita", async () => {
  const user = userEvent.setup();
  const oculto = { ...salvo, cliente: null, clienteVinculado: true };
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([oculto]))
    .mockResolvedValueOnce(Response.json(oculto))
    .mockResolvedValueOnce(Response.json({}, { status: 500 }))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  expect(await screen.findByText(/Para emitir/)).toBeTruthy();
  expect(screen.queryByText("Trocar cliente")).toBeNull();
  await user.type(screen.getByLabelText("Observações para o cliente"), "Teste");
  await user.click(screen.getByText("Salvar rascunho"));
  expect(JSON.parse(fetch.mock.calls[2][1].body)).not.toHaveProperty("clienteId");
  await user.click(screen.getByText("Remover cliente"));
  await user.click(screen.getByText("Salvar rascunho"));
  expect(JSON.parse(fetch.mock.calls[3][1].body).clienteId).toBeNull();
  expect(fetch.mock.calls.every(([url]) => !url.includes("/clientes"))).toBe(true);
});

test("troca a seleção após conferir o CNPJ mascarado", async () => {
  const user = userEvent.setup();
  const cliente = { id: crypto.randomUUID(), nome: "Loja", documento: "**.***.***/****-12" };
  const anterior = { ...salvo, clienteVinculado: true, cliente: { ...cliente, id: crypto.randomUUID(), nome: "Ana" } };
  const fetch = vi.fn()
    .mockResolvedValueOnce(pagina([anterior]))
    .mockResolvedValueOnce(Response.json(anterior))
    .mockResolvedValueOnce(Response.json({ cliente }))
    .mockResolvedValueOnce(Response.json(salvo))
    .mockResolvedValueOnce(pagina([salvo]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} clientesHabilitados />);
  await user.click(await screen.findByRole("button", { name: "Abrir ORC-000001" }));
  await user.click(await screen.findByText("Trocar cliente"));
  await user.type(screen.getByLabelText("CPF ou CNPJ"), "00.000.000/E08G-12{Enter}");
  expect(await screen.findByText(/Loja.*-12/)).toBeTruthy();
  await user.click(screen.getByText("Vincular cliente"));
  await user.click(screen.getByText("Salvar rascunho"));
  expect(JSON.parse(fetch.mock.calls[3][1].body).clienteId).toBe(cliente.id);
});

test("confirma a emissão explicitamente e mostra a versão comercial sem editor", async () => {
  const user = userEvent.setup();
  const detalhe = {
    ...salvo,
    janelaValidade: {minima:"2026-12-24", sugerida:"2026-12-31", maxima:"2027-03-24"},
    conferenciaPrecos:{podeAutorizarExcecao:false,itens:[{produtoId:produto.produtoId,vigente:produto}]},
  };
  const emitido = {
    ...salvo,estado:"EMITIDO",versaoComercial:1,emitidoEm:"2026-12-24T15:00:00Z",
    validadeAte:"2027-01-01T02:59:59.999Z",responsavel:"Ana",empresa:"Loja",filial:"Centro",
    condicoes:"Sem reserva",itens:[{...salvo.itens[0],atributos:["Carvalho"]}],
  };
  const fetch = vi.fn().mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(Response.json(emitido,{status:201}))
    .mockResolvedValueOnce(pagina([emitido]));
  vi.stubGlobal("fetch",fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId}/>,{wrapper:ToastProvider});
  await user.click(await screen.findByRole("button",{name:"Abrir ORC-000001"}));
  await user.click(screen.getByRole("button",{name:"Visualizar prévia"}));
  const previa=screen.getByRole("dialog",{name:/RASCUNHO/});
  expect(within(previa).getByText(/Total · R/)).toBeTruthy();
  expect(within(previa).queryByText(/Baixar PDF|31\/12\/2026|Emitir orçamento/)).toBeNull();
  await user.click(within(previa).getByText("Voltar à edição"));
  expect((screen.getByLabelText(/Validade da proposta/) as HTMLInputElement).value).toBe("2026-12-31");
  await user.click(screen.getByRole("button",{name:"Emitir orçamento"}));
  expect(fetch).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole("button",{name:"Confirmar emissão"}));
  expect(await screen.findByText(/Carvalho/)).toBeTruthy();
  expect(within(screen.getByRole('dialog')).getByText(/31\/12\/2026/)).toBeTruthy();
  expect(screen.queryByText("Salvar rascunho")).toBeNull();
  fetch.mockResolvedValueOnce(Response.json({code:"INTERNAL"},{status:500}))
    .mockResolvedValueOnce(new Response("%PDF-1.7\n%%EOF",{headers:{"Content-Type":"application/pdf"}}));
  const baixar=screen.getByRole("button",{name:"Baixar PDF"});
  await user.click(baixar);
  expect(await screen.findByText(/Versão 1 emitida.*Tente novamente/)).toBeTruthy();
  const criar=vi.fn(()=>"blob:versao");
  vi.stubGlobal("URL",class extends URL { static createObjectURL=criar;static revokeObjectURL=vi.fn(); });
  const clique=vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
  await user.click(baixar);
  await waitFor(()=>expect(clique).toHaveBeenCalledOnce());
  expect((clique.mock.instances[0] as HTMLAnchorElement).download).toBe("ORC-000001-v1.pdf");
  expect(fetch.mock.calls.slice(-2).map(([url])=>url)).toEqual(Array(2).fill(
    "/api/empresa/empresas/"+empresaId+"/filiais/"+filialId+"/orcamentos/"+salvo.id+"/versoes/1/pdf"));
  expect(fetch.mock.calls[2][0]).toContain("/"+salvo.id+"/emitir");
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
    chaveIdempotencia:expect.any(String),validade:"2026-12-31",versaoEsperada:1,
    itens:[{produtoId:produto.produtoId,referencia:produto.referencia}],
  });
});

test("confirma descarte da validade e distingue emissão de falha de apresentação", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const user = userEvent.setup();
  const detalhe = {
    ...salvo, janelaValidade: {minima:"2026-12-24", sugerida:"2026-12-31", maxima:"2027-03-24"},
  };
  const emitido = {
    ...salvo,estado:"EMITIDO",versaoComercial:1,emitidoEm:"2026-12-24T15:00:00Z",
    validadeAte:"2026-12-25T02:59:59.999Z",responsavel:"Ana",empresa:"Loja",filial:"Centro",
    condicoes:"Sem reserva",itens:[{...salvo.itens[0],atributos:["Carvalho"]}],
  };
  const fetch = vi.fn().mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(Response.json({...emitido,itens:null},{status:201}))
    .mockResolvedValueOnce(pagina([emitido]))
    .mockResolvedValueOnce(Response.json({...emitido,estado:"EXPIRADO"}));
  vi.stubGlobal("fetch",fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId}/>,{wrapper:ToastProvider});
  await user.click(await screen.findByRole("button",{name:"Abrir ORC-000001"}));
  const data=screen.getByLabelText(/Validade da proposta/);
  const botao=screen.getByRole("button",{name:"Emitir orçamento"}) as HTMLButtonElement;
  fireEvent.change(data, {target:{value:"2027-03-25"}});
  expect(botao.disabled).toBe(true);
  fireEvent.change(data, {target:{value:"2027-03-24"}});
  expect(botao.disabled).toBe(false);
  fireEvent.change(data, {target:{value:"2026-12-24"}});
  expect((screen.getByText("Salvar rascunho") as HTMLButtonElement).disabled).toBe(true);
  await user.keyboard("{Escape}");
  await user.click(screen.getByText("Continuar editando"));
  await user.click(screen.getByRole("button",{name:"Emitir orçamento"}));
  await user.click(screen.getByRole("button",{name:"Confirmar emissão"}));
  expect(await screen.findByText(/Não foi possível exibir/)).toBeTruthy();
  await user.click(screen.getByRole("button",{name:"Voltar à lista"}));
  await user.click(await screen.findByRole("button",{name:"Abrir ORC-000001"}));
  expect(await screen.findByText(/ORÇAMENTO EXPIRADO/)).toBeTruthy();
  expect(fetch.mock.calls.filter(([,options])=>options.method==="POST")).toHaveLength(1);
});

test.each([
  ["EM_CONVERSAO", "Em conversão", "ATIVA", undefined, "Em conversão"],
  ["CONVERTIDO", "Convertido", "CONCLUIDA", "DEVOLVIDA_PARCIAL", "Devolução parcial"],
])("exibe %s e preserva apenas a consulta e a reimpressão", async (estado, rotulo, tentativa, situacaoVenda, resultado) => {
  const d = {
    ...salvo, estado, versaoAtual: 1, versaoComercial: 1,
    emitidoEm: "2026-12-24T15:00:00Z", validadeAte: "2027-01-01T02:59:59.999Z",
    itens: [{ ...salvo.itens[0], atributos: [] }],
    tentativas: [
      { estado: "ENCERRADA", criadaEm: "2026-12-25T15:00:00Z", situacaoVenda: "EXPIRADA" },
      { estado: tentativa, criadaEm: "2026-12-26T15:00:00Z", situacaoVenda },
    ],
  };
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const fetch = vi.fn().mockResolvedValueOnce(pagina([])).mockResolvedValueOnce(pagina([d])).mockResolvedValueOnce(Response.json(d));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, { wrapper: ToastProvider });
  const user = userEvent.setup();
  await screen.findByText("Nenhum orçamento salvo");
  await user.selectOptions(screen.getByLabelText("Situação"), estado);
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  const abrir = await screen.findByRole("button", { name: "Abrir ORC-000001" });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ pagina: 1, estado });
  expect(screen.getByRole("cell", { name: new RegExp(rotulo) })).toBeTruthy();
  abrir.focus();
  await userEvent.keyboard("{Enter}");
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByText(/Expirada/)).toBeTruthy();
  await act(async () => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  expect(dialog.getByRole("heading", { name: "Tentativa 2" })).toBeTruthy();
  expect(dialog.getByText(resultado)).toBeTruthy();
  expect(dialog.getByText("Baixar PDF")).toBeTruthy();
  expect(dialog.queryByRole("button", { name: /revisão|Cancelar orçamento|Converter/i })).toBeNull();
});

test.each([
  [true, "0.00", false, true],
  [true, "10.00", false, false],
  [false, "0.00", false, false],
  [true, "0.00", true, false],
] as const)("B06 restringe a conversão por sessão %s, frete %s e revisão %s", async (habilitada, frete, revisaoAtiva, pode) => {
  const d = { ...salvo, frete, revisaoAtiva, estado:"EMITIDO", versaoAtual:1, versaoComercial:1,
    emitidoEm:"2026-12-24T15:00:00Z", validadeAte:"2027-01-01T02:59:59.999Z",
    itens:[{...salvo.itens[0], atributos:[]}] };
  const fetch = vi.fn().mockResolvedValueOnce(pagina([d])).mockResolvedValueOnce(Response.json(d));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} conversaoHabilitada={habilitada} />, {wrapper:ToastProvider});
  await userEvent.click(await screen.findByRole("button", {name:"Abrir ORC-000001"}));
  const dialog = within(await screen.findByRole("dialog"));
  expect(!!dialog.queryByRole("button", {name:"Converter em venda"})).toBe(pode);
  if (revisaoAtiva) expect(dialog.getByText(/emita ou descarte/i)).toBeTruthy();
  if (frete !== "0.00") expect(dialog.getByText(/sem frete para retirada/i)).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("navega pela versão substituída e confirma descarte da revisão com motivo", async () => {
  const user = userEvent.setup();
  const atual = {
    ...salvo,
    versaoAtual: 4,
    revisaoAtiva: true,
    versaoComercial: 2,
    estado: "EMITIDO",
    emitidoEm: "2026-12-24T15:00:00Z",
    validadeAte: "2027-01-01T02:59:59.999Z",
    responsavel: "Ana",
    itens: [{ ...salvo.itens[0], atributos: [] }],
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([atual]))
    .mockResolvedValueOnce(Response.json(atual))
    .mockResolvedValueOnce(
      Response.json({
        ...atual,
        estado: "SUBSTITUIDA",
        versaoComercial: 1,
        revisaoAtiva: false,
        responsavel: "Bia",
      }),
    )
    .mockResolvedValueOnce(Response.json(atual))
    .mockResolvedValueOnce(Response.json({code:"CONFLICT"},{status:409}))
    .mockResolvedValueOnce(Response.json({...salvo,versao:5,revisaoAtiva:true}))
    .mockResolvedValueOnce(Response.json({ versao: 6 }, { status: 201 }))
    .mockResolvedValueOnce(pagina([{ ...atual, revisaoAtiva: false }]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, {
    wrapper: ToastProvider,
  });
  await user.click(
    await screen.findByRole("button", { name: "Abrir ORC-000001" }),
  );
  await user.click(screen.getByText("Versão anterior"));
  expect(await screen.findByText(/VERSÃO SUBSTITUÍDA/)).toBeTruthy();
  expect(screen.getByText(/Responsável pela emissão · Bia/)).toBeTruthy();
  expect(screen.queryByText("Descartar revisão")).toBeNull();
  await user.click(screen.getByText("Versão atual"));
  await user.click(await screen.findByText("Descartar revisão"));
  expect(
    (screen.getByText("Confirmar descarte") as HTMLButtonElement).disabled,
  ).toBe(true);
  await user.type(
    screen.getByLabelText("Justificativa do descarte"),
    "Condição mantida",
  );
  await user.click(screen.getByText("Confirmar descarte"));
  await user.click(await screen.findByText("Conferir revisão atualizada"));
  expect((screen.getByLabelText("Justificativa do descarte") as HTMLTextAreaElement).value).toBe("Condição mantida");
  await user.click(screen.getByText("Confirmar descarte"));
  expect(JSON.parse(fetch.mock.calls[6][1].body)).toMatchObject({versaoEsperada:5,justificativa:"Condição mantida"});
  expect(fetch.mock.calls[2][0]).toContain("/versoes/1");
  expect(fetch.mock.calls[4][0]).toContain("/descartar");
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toMatchObject({
    versaoEsperada: 4,
    confirmado: true,
    justificativa: "Condição mantida",
  });
});

test("inicia revisão e bloqueia a extensão da condição anterior pelo vendedor", async () => {
  const user = userEvent.setup();
  const atual = {
    ...salvo,
    versaoAtual: 1,
    revisaoAtiva: false,
    versaoComercial: 1,
    estado: "EMITIDO",
    emitidoEm: "2026-12-24T15:00:00Z",
    validadeAte: "2026-12-26T02:59:59.999Z",
    responsavel: "Ana",
    itens: [{ ...salvo.itens[0], atributos: [] }],
  };
  const detalhe = {
    ...salvo,
    versao: 2,
    revisaoAtiva: true,
    janelaValidade: {
      minima: "2026-12-24",
      sugerida: "2026-12-31",
      maxima: "2027-03-24",
    },
    conferenciaPrecos: {
      podeAutorizarExcecao: false,
      itens: [
        {
          produtoId: produto.produtoId,
          precoDaProposta: true, precoAnterior: "499.00",
          preservarAte: atual.validadeAte,
          exigeExcecao: false,
          vigente: { ...produto, precoUnitario: "800.00" },
        },
      ],
    },
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([atual]))
    .mockResolvedValueOnce(Response.json(atual))
    .mockResolvedValueOnce(Response.json({ versao: 2 }, { status: 201 }))
    .mockResolvedValueOnce(Response.json(detalhe))
    .mockResolvedValueOnce(pagina([atual]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, {
    wrapper: ToastProvider,
  });
  await user.click(
    await screen.findByRole("button", { name: "Abrir ORC-000001" }),
  );
  await user.click(screen.getByText("Iniciar revisão"));
  const anterior = (await screen.findByRole("radio", {
    name: /Preço anterior/,
  })) as HTMLInputElement;
  expect(screen.getByText(/Preço anterior · R\$ 499,00/)).toBeTruthy();
  expect(anterior.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/Validade da proposta/), {
    target: { value: "2026-12-25" },
  });
  await user.click(anterior);
  expect(anterior.checked).toBe(true);
  expect(fetch.mock.calls[2][0]).toContain("/revisar");
  expect(fetch.mock.calls[3][0]).toContain("/revisao");
});

test("confirma cancelamento pelo teclado, devolve foco e reabre somente para leitura", async () => {
  const user = userEvent.setup();
  const cancelado = { ...salvo, estado: "CANCELADO", versao: 2 };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json({ ...salvo, podeCancelar: true }))
    .mockResolvedValueOnce(Response.json({ estado: "CANCELADO", versao: 2 }))
    .mockResolvedValueOnce(pagina([cancelado]))
    .mockResolvedValueOnce(Response.json(cancelado));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, {
    wrapper: ToastProvider,
  });
  const abrir = () =>
    screen.findByRole("button", { name: "Abrir " + salvo.numero });
  await user.click(await abrir());
  const botao = await screen.findByRole("button", {
    name: "Cancelar orçamento",
  });
  await user.click(botao);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(document.activeElement).toBe(botao));
  await user.keyboard("{Enter}");
  const motivo = await screen.findByLabelText("Justificativa do cancelamento");
  expect(document.activeElement).toBe(motivo);
  const confirmar = screen.getByRole("button", {
    name: "Confirmar cancelamento",
  });
  expect(confirmar.hasAttribute("disabled")).toBe(true);
  await user.type(motivo, "Desistência");
  await user.keyboard("{Tab}{Tab}{Enter}");
  await screen.findByText("Cancelado", {selector:"td, dd"});
  const retorno = await abrir();
  await waitFor(() => expect(document.activeElement).toBe(retorno));
  expect(fetch.mock.calls[2][0]).toMatch(/\/cancelar$/);
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toMatchObject({
    confirmado: true,
    justificativa: "Desistência",
    versaoEsperada: 1,
    comercialEsperada: null,
  });
  await user.click(await abrir());
  expect(await screen.findByText(/ORÇAMENTO CANCELADO/)).toBeTruthy();
  expect(screen.queryByText("Salvar rascunho")).toBeNull();
  expect(screen.queryByText("Cancelar orçamento")).toBeNull();
});

test("reconfere a versão após conflito sem apagar a justificativa", async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([salvo]))
    .mockResolvedValueOnce(Response.json({ ...salvo, podeCancelar: true }))
    .mockResolvedValueOnce(Response.json({}, { status: 409 }))
    .mockResolvedValueOnce(
      Response.json({
        ...salvo,
        versao: 2,
        podeCancelar: true,
        observacoes: "Dados revistos",
      }),
    )
    .mockResolvedValueOnce(Response.json({ estado: "CANCELADO", versao: 3 }))
    .mockResolvedValueOnce(
      pagina([{ ...salvo, estado: "CANCELADO", versao: 3 }]),
    );
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, {
    wrapper: ToastProvider,
  });
  await user.click(
    await screen.findByRole("button", { name: "Abrir " + salvo.numero }),
  );
  await user.click(await screen.findByText("Cancelar orçamento"));
  await user.type(
    await screen.findByLabelText("Justificativa do cancelamento"),
    "Desistência",
  );
  await user.click(screen.getByText("Confirmar cancelamento"));
  await user.click(await screen.findByText("Conferir versão atual"));
  expect(await screen.findByText("Dados revistos")).toBeTruthy();
  expect(screen.getByDisplayValue("Desistência")).toBeTruthy();
  await user.click(screen.getByText("Confirmar cancelamento"));
  await screen.findByText("Cancelado", {selector:"td, dd"});
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toMatchObject({
    versaoEsperada: 2,
    justificativa: "Desistência",
  });
});

test("retorna à última página válida após cancelar o único rascunho da página filtrada", async () => {
  const user = userEvent.setup();
  const outro = { ...salvo, numero: "ORC-000002", id: crypto.randomUUID() };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pagina([]))
    .mockResolvedValueOnce(
      Response.json({ itens: [outro], pagina: 1, limite: 1, total: 2 }),
    )
    .mockResolvedValueOnce(
      Response.json({ itens: [salvo], pagina: 2, limite: 1, total: 2 }),
    )
    .mockResolvedValueOnce(Response.json({ ...salvo, podeCancelar: true }))
    .mockResolvedValueOnce(Response.json({ estado: "CANCELADO", versao: 2 }))
    .mockResolvedValueOnce(
      Response.json({ itens: [], pagina: 2, limite: 1, total: 1 }),
    )
    .mockResolvedValueOnce(pagina([outro]));
  vi.stubGlobal("fetch", fetch);
  render(<OrcamentosScreen empresaId={empresaId} filialId={filialId} />, {
    wrapper: ToastProvider,
  });
  await screen.findByText("Nenhum orçamento salvo");
  await user.selectOptions(screen.getByLabelText("Situação"), "RASCUNHO");
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  await user.click(
    await screen.findByRole("button", { name: "Ir para a próxima página" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Abrir ORC-000001" }),
  );
  await user.click(await screen.findByText("Cancelar orçamento"));
  await user.type(
    await screen.findByLabelText("Justificativa do cancelamento"),
    "Desistência",
  );
  await user.click(screen.getByText("Confirmar cancelamento"));
  expect(
    await screen.findByRole("button", { name: "Abrir ORC-000002" }),
  ).toBeTruthy();
  expect(JSON.parse(fetch.mock.calls[6][1].body)).toEqual({
    estado: "RASCUNHO",
    pagina: 1,
  });
});
