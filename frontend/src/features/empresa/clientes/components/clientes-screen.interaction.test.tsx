import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { ClientesScreen } from "./clientes-screen";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const cliente = {
  id: "33333333-3333-4333-8333-333333333333",
  cpf: "52998224725",
  cnpj: null,
  nome: "Maria da Silva",
  bairro: "Centro",
};
const clienteDetalhe = {
  ...cliente,
  versao: 1,
  telefone: null,
  endereco: {
    cep: "01310100",
    logradouro: "Avenida Paulista",
    numero: "12A",
    complemento: null,
    bairro: "Centro",
    cidade: "São Paulo",
    uf: "SP",
  },
};

function listar() {
  return Response.json({ itens: [cliente], total: 1, pagina: 1, limite: 20 });
}

function abrirClientes({
  filial = filialId,
  vendas = true,
  busca = "",
  pagina = 1,
}: { filial?: string | null; vendas?: boolean; busca?: string; pagina?: number } = {}) {
  render(
    <ToastProvider>
      <ClientesScreen
        empresaId={empresaId}
        filialId={filial}
        vendasHabilitadas={vendas}
        initialQuery={{ busca, pagina }}
      />
    </ToastProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/app/clientes");
});

test("operacional vê o documento completo e consulta o endereço do cliente", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith(cliente.id) ? Response.json(clienteDetalhe) : listar(),
    ),
  );
  abrirClientes();

  expect(await screen.findByText("529.982.247-25")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Mais ações para Maria da Silva" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Ver detalhes" }));
  expect(await screen.findByText("Avenida Paulista")).toBeTruthy();
});

test("oferece o atalho do PDV só no menu da linha com venda habilitada", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    url.endsWith(cliente.id) ? Response.json(clienteDetalhe) : listar(),
  ));
  abrirClientes();
  const usuario = userEvent.setup();
  const menu = await screen.findByRole("button", { name: "Mais ações para Maria da Silva" });
  expect(screen.queryByText("Usar cliente no PDV")).toBeNull();
  menu.focus();
  await usuario.keyboard("{Enter}");
  const atalho = screen.getByRole("menuitem", { name: "Usar cliente no PDV" });
  expect(atalho.getAttribute("href")).toBe(`/app/vendas/nova?filialId=${filialId}&selecaoCliente=${cliente.id}`);
  await usuario.keyboard("{Escape}");
  expect(document.activeElement).toBe(menu);
  await usuario.click(menu);
  await usuario.click(screen.getByRole("menuitem", { name: "Ver detalhes" }));
  await screen.findByText("Avenida Paulista");
  expect(screen.queryByText(/abrir no pdv|usar cliente no pdv/i)).toBeNull();
  await usuario.keyboard("{Escape}");
  await waitFor(() => expect(document.activeElement).toBe(menu));
});

test("mantém a edição e a consulta quando Vendas e Caixa está desabilitado", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => listar()));
  abrirClientes({ vendas: false });
  expect(await screen.findByRole("button", { name: "Editar Maria da Silva" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Mais ações para Maria da Silva" }));
  expect(screen.getByRole("menuitem", { name: "Ver detalhes" })).toBeTruthy();
  expect(screen.queryByRole("menuitem", { name: "Usar cliente no PDV" })).toBeNull();
});

test("mostra apenas a ação de consulta no consolidado de clientes", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    url.endsWith(cliente.id) ? Response.json(clienteDetalhe) : listar(),
  ));
  abrirClientes({ filial: null });
  const ver = await screen.findByRole("button", { name: "Ver detalhes de Maria da Silva" });
  expect(screen.queryByRole("button", { name: /mais ações|editar|cadastrar cliente/i })).toBeNull();
  await userEvent.click(ver);
  expect(await screen.findByText("Avenida Paulista")).toBeTruthy();
});

test("protege o CPF na busca e mostra o resultado exato na listagem", async () => {
  const documento = "529.982.247-25";
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? Response.json({ cliente: clienteDetalhe }) : Response.json({
      itens: [{ ...cliente, nome: "Outro cliente" }], total: 1, pagina: 1, limite: 20,
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  abrirClientes();
  await screen.findByText("Outro cliente");
  const urlInicial = window.location.href;
  const usuario = userEvent.setup();

  await usuario.type(screen.getByRole("searchbox", { name: "Nome ou razão social" }), documento);
  await usuario.click(screen.getByRole("button", { name: "Buscar" }));

  const aviso = screen.getByRole("alert");
  expect(aviso.textContent).toContain("Use o nome ou a razão social");
  expect(
    screen.getByRole("searchbox", { name: "Nome ou razão social" }).getAttribute("aria-describedby"),
  ).toBe(aviso.id);
  expect(window.location.href).toBe(urlInicial);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  await usuario.clear(screen.getByRole("searchbox", { name: "Nome ou razão social" }));
  await usuario.type(screen.getByRole("textbox", { name: "CPF ou CNPJ" }), documento);
  await usuario.click(screen.getByRole("button", { name: "Buscar" }));
  expect(await screen.findByText("Maria da Silva")).toBeTruthy();
  expect(screen.queryByText("Outro cliente")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();

  const [urlBusca, opcoes] = fetchMock.mock.calls[1];
  expect(urlBusca).toMatch(/\/clientes\/busca$/);
  expect(window.location.href).toBe(urlInicial);
  expect(opcoes?.method).toBe("POST");
  expect(JSON.parse(String(opcoes?.body))).toEqual({ documento });
});

test("aplica nome e CNPJ alfanumérico juntos, valida o documento e limpa a busca na filial", async () => {
  const usuario = userEvent.setup();
  const documento = "12ABC34501DE35";
  const empresa = { ...clienteDetalhe, cpf: null, cnpj: documento, nome: "Comercial Padrão" };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return Response.json({ cliente: empresa });
    const params = new URL(url, window.location.origin).searchParams;
    return Response.json({
      itens: [cliente], total: 21, pagina: Number(params.get("pagina") ?? 1), limite: 20,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", `/app/clientes?filialId=${filialId}&pagina=2`);
  abrirClientes({ pagina: 2 });
  await screen.findByText(/Página 2/);

  const nome = screen.getByRole<HTMLInputElement>("searchbox", { name: "Nome ou razão social" });
  const campoDocumento = screen.getByRole<HTMLInputElement>("textbox", { name: "CPF ou CNPJ" });
  await usuario.type(nome, "PADRÃO");
  await usuario.type(campoDocumento, "12");
  await usuario.click(screen.getByRole("button", { name: "Buscar" }));
  expect(screen.getByRole("alert").id).toBe(campoDocumento.getAttribute("aria-describedby"));
  expect(fetchMock).toHaveBeenCalledTimes(1);

  await usuario.clear(campoDocumento);
  await usuario.type(campoDocumento, documento);
  await usuario.click(screen.getByRole("button", { name: "Buscar" }));
  expect(await screen.findByText("Comercial Padrão")).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get("busca")).toBe("PADRÃO");
  expect(window.location.search).not.toContain(documento);

  await usuario.clear(nome);
  await usuario.type(nome, "Outro nome");
  await usuario.click(screen.getByRole("button", { name: "Buscar" }));
  expect(await screen.findByText("Nenhum cliente encontrado")).toBeTruthy();
  expect(screen.queryByText("Comercial Padrão")).toBeNull();

  await usuario.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect(await screen.findByText(/Página 1/)).toBeTruthy();
  expect(nome.value).toBe("");
  expect(campoDocumento.value).toBe("");
  expect(window.location.search).toBe(`?filialId=${filialId}`);
});

test("edita pelo grid, preserva o número digitado no conflito e volta à listagem ao salvar", async () => {
  const usuario = userEvent.setup();
  const versaoAtual = {
    ...clienteDetalhe,
    versao: 2,
    endereco: { ...clienteDetalhe.endereco, bairro: "Bela Vista" },
  };
  const alteracoes: unknown[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith(cliente.id)) {
      const params = new URL(url, window.location.origin).searchParams;
      const item = { ...cliente, bairro: alteracoes.length > 1 ? "Bela Vista" : "Centro" };
      return Response.json({
        itens: params.get("busca") === "Silva" ? [item] : [],
        total: 21,
        pagina: Number(params.get("pagina") ?? 1),
        limite: 20,
      });
    }
    if (init?.method !== "PATCH") {
      return Response.json(alteracoes.length ? versaoAtual : clienteDetalhe);
    }

    alteracoes.push(JSON.parse(String(init.body)));
    return alteracoes.length === 1
      ? Response.json({ code: "CONFLICT" }, { status: 409 })
      : Response.json({
          ...versaoAtual,
          versao: 3,
          endereco: { ...versaoAtual.endereco, numero: "20" },
        });
  });
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", "/app/clientes?busca=Silva&pagina=2");
  abrirClientes({ busca: "Silva", pagina: 2 });

  await usuario.click(await screen.findByRole("button", { name: "Editar Maria da Silva" }));
  expect(await screen.findByRole("dialog", { name: "Editar cliente" })).toBeTruthy();
  const numero = screen.getByRole("textbox", { name: "Número" });
  await usuario.clear(numero);
  await usuario.type(numero, "20");
  await usuario.click(screen.getByRole("button", { name: "Salvar cliente" }));

  await usuario.click(await screen.findByRole("button", { name: "Revisar cadastro atual" }));
  await usuario.click(await screen.findByRole("button", { name: "Usar versão atual" }));
  expect((numero as HTMLInputElement).value).toBe("20");
  await usuario.click(screen.getByRole("button", { name: "Salvar cliente" }));
  await screen.findByText("Cliente atualizado");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await screen.findByText("Bela Vista")).toBeTruthy();
  expect(screen.getByText(/Página 2/)).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Nome ou razão social" }).value).toBe("Silva");

  expect(alteracoes).toEqual([
    { versaoEsperada: 1, endereco: { ...clienteDetalhe.endereco, numero: "20" } },
    { versaoEsperada: 2, endereco: { ...versaoAtual.endereco, numero: "20" } },
  ]);
});

test("ao mudar o nome para fora do filtro, retira o cliente do grid após salvar", async () => {
  const usuario = userEvent.setup();
  let cadastro = clienteDetalhe;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const rota = new URL(url, window.location.origin);
    if (init?.method === "PATCH") {
      const { nome } = JSON.parse(String(init.body));
      cadastro = { ...cadastro, nome, versao: 2 };
      return Response.json(cadastro);
    }
    if (rota.pathname.endsWith(cliente.id)) return Response.json(cadastro);
    const nome = rota.searchParams.get("busca");
    const itens = !nome || cadastro.nome.includes(nome) ? [{ ...cliente, nome: cadastro.nome }] : [];
    return Response.json({ itens, total: itens.length, pagina: 1, limite: 20 });
  }));
  abrirClientes();
  await screen.findByText("Maria da Silva");
  const busca = screen.getByRole<HTMLInputElement>("searchbox", { name: "Nome ou razão social" });
  await usuario.type(busca, "Silva");
  await usuario.click(screen.getByRole("button", { name: "Buscar" }));
  await usuario.click(await screen.findByRole("button", { name: "Editar Maria da Silva" }));
  const nome = await screen.findByRole("textbox", { name: "Nome ou razão social" });
  await usuario.clear(nome);
  await usuario.type(nome, "Maria Oliveira");
  await usuario.click(screen.getByRole("button", { name: "Salvar cliente" }));
  expect(await screen.findByText("Nenhum cliente encontrado")).toBeTruthy();
  expect(busca.value).toBe("Silva");
});
