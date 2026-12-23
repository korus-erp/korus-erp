import type { ReactElement } from "react";
import { ToastProvider } from "@/components/ui/toast";
import {
  cleanup,
  fireEvent,
  render as renderView,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { DistributionTable } from "./distribution-table";
import { LocaisScreen } from "./locais-screen";
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const local = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  codigo: "A",
  descricao: "Depósito",
  ativo: true,
  protegido: false,
};
const protegido = {
  ...local,
  id: filial,
  codigo: "NAO_ALOCADO",
  descricao: "Não alocado",
  protegido: true,
};
const saldo = {
  produtoId: filial,
  localId: protegido.id,
  produto: "Cabo",
  local: "Não alocado",
  quantidade: 10,
  disponivel: 8,
  reservado: 2,
};
const movimento = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  produtoId: filial,
  produto: "Cabo",
  origemLocalId: local.id,
  destinoLocalId: protegido.id,
  origem: "Depósito",
  destino: "Não alocado",
  quantidade: 2,
  ocorridoEm: "2026-10-23T12:00:00Z",
  responsavel: "Operador",
  movimentoOriginalId: null,
};
const pagina = (itens: unknown[]) => ({
  itens,
  total: itens.length,
  pagina: 1,
  limite: 20,
});
function mockBackend(
  mutation: (
    url: string,
    body: Record<string, unknown>,
  ) => Promise<Response> = async () => Response.json({}),
) {
  const requests = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost:3000");
    if (init?.method && init.method !== "GET")
      return mutation(url.pathname, JSON.parse(String(init.body)));
    const itens = url.pathname.endsWith("/produtos")
      ? [{ id: filial, nome: "Cabo", controleEstoque: "QUANTIDADE" }]
      : url.pathname.endsWith("/saldos")
        ? [saldo]
        : url.pathname.endsWith("/movimentos")
          ? [movimento]
          : [local, protegido];
    return Response.json(pagina(itens));
  });
  vi.stubGlobal("fetch", requests);
  return requests;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.replace.mockReset();
});

test("locais mobile usa seletor e mantém ações do histórico nos cards", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  mockBackend();
  const user = userEvent.setup();
  render(<LocaisScreen administrador filialVinculada={filial} />);
  const records = await screen.findByRole("list", { name: "Locais da filial" });
  expect(screen.queryByRole("table")).toBeNull();
  expect(await within(records).findByText("Depósito")).toBeTruthy();
  expect(within(records).queryByRole("button", { name: "Editar NAO_ALOCADO" })).toBeNull();
  await user.selectOptions(screen.getByRole("combobox", { name: "Seções de locais de estoque" }), "historico");
  const details = await screen.findByRole("button", { name: "Detalhes" });
  await user.click(details);
  expect(screen.getByRole("dialog", { name: "Detalhes da movimentação entre locais" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(details);
});

test("cadastro em modal usa a filial da navbar, normaliza código e protege Não alocado", async () => {
  const mutation = vi.fn(async () => Response.json({}));
  const backend = mockBackend(mutation);
  const user = userEvent.setup();
  render(
    <LocaisScreen
      administrador
      filialVinculada={null}
      inicial={{ filialId: filial }}
    />,
  );
  const tabela = await screen.findByRole("table", { name: "Locais da filial" });
  await within(tabela).findByRole("cell", { name: "Depósito" });
  expect(
    within(tabela)
      .getAllByRole("columnheader")
      .map((item) => item.textContent),
  ).toEqual(["Código", "Descrição", "Situação", "Ações"]);
  expect(
    within(tabela).queryByRole("button", { name: "Editar NAO_ALOCADO" }),
  ).toBeNull();
  expect(
    screen.queryByRole("form", { name: "Cadastrar ou editar local" }),
  ).toBeNull();
  await user.click(screen.getByRole("button", { name: "Novo local" }));
  await user.type(screen.getByLabelText("Código"), "b-1");
  await user.type(screen.getByLabelText("Descrição"), "Balcão");
  await user.click(screen.getByRole("button", { name: "Cadastrar local" }));
  await waitFor(() =>
    expect(mutation).toHaveBeenCalledWith(expect.any(String), {
      codigo: "B-1",
      descricao: "Balcão",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("Operação confirmada.")).toBeTruthy();
  expect(screen.getAllByText("Operação confirmada.")).toHaveLength(1);
  expect(screen.getByText("Operação confirmada.").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(
    backend.mock.calls.every(
      ([input]) =>
        new URL(input, "http://localhost:3000").searchParams.get("filialId") ===
        filial,
    ),
  ).toBe(true);
});

test("sem filial selecionada orienta a usar a navbar e não consulta dados", () => {
  const backend = mockBackend();
  render(<LocaisScreen administrador filialVinculada={null} />);
  expect(
    screen.getByText("Selecione uma filial para consultar locais de estoque"),
  ).toBeTruthy();
  expect(backend).not.toHaveBeenCalled();
});

test("preserva escolha explícita de Todas as filiais ao sincronizar filtros", async () => {
  const request = mockBackend();
  render(<LocaisScreen administrador filialVinculada={null} inicial={{ contextoFiliais: "todas" }} />);
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(new URL(String(router.replace.mock.calls.at(-1)?.[0]), "http://localhost").searchParams.get("contextoFiliais")).toBe("todas");
  expect(request).not.toHaveBeenCalled();
});

test("busca de cadastro aplica texto e situação somente ao confirmar e volta à primeira página", async () => {
  const backend = mockBackend();
  const user = userEvent.setup();
  render(
    <LocaisScreen
      administrador
      filialVinculada={filial}
      inicial={{ pagina: "2" }}
    />,
  );
  await screen.findByRole("cell", { name: "Depósito" });
  backend.mockClear();
  router.replace.mockClear();
  const form = within(
    screen.getByRole("form", { name: "Buscar locais cadastrados" }),
  );
  await user.type(
    form.getByLabelText("Pesquisar código ou descrição"),
    "Depósito",
  );
  await user.selectOptions(form.getByLabelText("Situação"), "true");
  expect(backend).not.toHaveBeenCalled();
  await user.click(form.getByRole("button", { name: "Buscar" }));
  await waitFor(() =>
    expect(
      backend.mock.calls.some(([input]) => {
        const url = new URL(input, "http://localhost");
        return (
          url.pathname.endsWith("/locais") &&
          url.searchParams.get("pagina") === "1" &&
          url.searchParams.get("busca") === "Depósito" &&
          url.searchParams.get("ativo") === "true"
        );
      }),
    ).toBe(true),
  );
});

test("filtros e paginações de distribuição e histórico são independentes e persistem na URL", async () => {
  const backend = mockBackend();
  const user = userEvent.setup();
  render(
    <LocaisScreen
      administrador
      filialVinculada={filial}
      inicial={{ aba: "saldos", historicoPagina: "3" }}
    />,
  );
  await screen.findByRole("cell", { name: "8" });
  const form = within(
    screen.getByRole("form", { name: "Buscar produtos e saldos por local" }),
  );
  await user.selectOptions(form.getByLabelText("Filtrar produto"), filial);
  await user.selectOptions(form.getByLabelText("Filtrar local"), local.id);
  backend.mockClear();
  await user.click(form.getByRole("button", { name: "Buscar" }));
  await waitFor(() =>
    expect(
      backend.mock.calls.some(([input]) => {
        const url = new URL(input, "http://localhost");
        return (
          url.pathname.endsWith("/saldos") &&
          url.searchParams.get("localId") === local.id &&
          url.searchParams.get("produtoId") === filial
        );
      }),
    ).toBe(true),
  );
  expect(
    backend.mock.calls
      .filter(([input]) => input.includes("/movimentos"))
      .every(
        ([input]) =>
          !new URL(input, "http://localhost").searchParams.has("localId"),
      ),
  ).toBe(true);
  await user.click(screen.getByRole("tab", { name: "Histórico" }));
  expect(
    (screen.getByLabelText("Local do histórico") as HTMLSelectElement).value,
  ).toBe("");
  expect(router.replace.mock.calls.at(-1)?.[0]).toContain("historicoPagina=3");
  await user.click(screen.getByRole("tab", { name: "Produtos e Saldos" }));
  await user.click(form.getByRole("button", { name: "Limpar Busca" }));
  expect(
    (form.getByLabelText("Filtrar local") as HTMLSelectElement).value,
  ).toBe("");
});

test("troca de contexto da navbar fecha a edição e consulta a nova filial", async () => {
  const backend = mockBackend();
  const user = userEvent.setup();
  const { rerender } = render(
    <LocaisScreen key={filial} administrador filialVinculada={filial} />,
  );
  await user.click(await screen.findByRole("button", { name: "Editar A" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  backend.mockClear();
  rerender(
    <LocaisScreen key={local.id} administrador filialVinculada={local.id} />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  await screen.findByRole("cell", { name: "Depósito" });
  expect(
    backend.mock.calls.every(
      ([input]) =>
        new URL(input, "http://localhost").searchParams.get("filialId") ===
        local.id,
    ),
  ).toBe(true);
});

test("operacional consulta mas não recebe cadastro ou ações de estado", async () => {
  mockBackend();
  render(<LocaisScreen administrador={false} filialVinculada={filial} />);
  await screen.findByRole("cell", { name: "NAO_ALOCADO" });
  expect(screen.queryByRole("button", { name: "Novo local" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Mais ações para/ })).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "Ações" })).toBeNull();
});

test("inativação exige confirmação e conflito oferece distribuição filtrada", async () => {
  const mutation = vi.fn(async () =>
    Response.json({ code: "CONFLICT" }, { status: 409 }),
  );
  mockBackend(mutation);
  const user = userEvent.setup();
  render(<LocaisScreen administrador filialVinculada={filial} />);
  await user.click(await screen.findByRole("button", { name: "Mais ações para Depósito (A)" }));
  await user.click(screen.getByRole("menuitem", { name: "Inativar A" }));
  expect(mutation).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", { name: "Confirmar mudança de estado" }),
  );
  await waitFor(() => expect(mutation).toHaveBeenCalledTimes(1));
  await user.click(
    screen.getByRole("button", { name: "Ver Produtos e Saldos deste local" }),
  );
  expect(
    screen
      .getByRole("tab", { name: "Produtos e Saldos" })
      .getAttribute("aria-selected"),
  ).toBe("true");
  expect(
    (screen.getByLabelText("Filtrar local") as HTMLSelectElement).value,
  ).toBe(local.id);
});

test("falha de edição preserva descrição e código permanece imutável", async () => {
  const mutation = vi.fn(async () => Response.json({}, { status: 409 }));
  mockBackend(mutation);
  const user = userEvent.setup();
  render(<LocaisScreen administrador filialVinculada={filial} />);
  await user.click(await screen.findByRole("button", { name: "Editar A" }));
  fireEvent.change(screen.getByLabelText("Descrição"), {
    target: { value: "Depósito novo" },
  });
  await user.click(screen.getByRole("button", { name: "Salvar descrição" }));
  await waitFor(() => expect(mutation).toHaveBeenCalledTimes(1));
  expect((screen.getByLabelText("Descrição") as HTMLInputElement).value).toBe(
    "Depósito novo",
  );
  expect((screen.getByLabelText("Código") as HTMLInputElement).disabled).toBe(
    true,
  );
});

test("sucesso da movimentação limpa todos os campos somente após confirmação do servidor", async () => {
  let resolver: (r: Response) => void = () => {};
  const mutation = vi.fn(() => new Promise<Response>((resolve) => {
    resolver = resolve;
  }));
  mockBackend(mutation);
  const user = userEvent.setup();
  render(
    <LocaisScreen administrador={false} filialVinculada={filial}
      inicial={{ aba: "movimentacao", moverProdutoId: filial, origemLocalId: protegido.id }} />,
  );
  await screen.findByRole("option", { name: "Cabo" });
  await user.selectOptions(screen.getByLabelText("Local de destino"), local.id);
  fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "3" } });
  await user.type(screen.getByLabelText("Observação (opcional)"), "Conferência");
  await user.click(screen.getByText("Refinar opções de produto e local"));
  await user.type(screen.getByLabelText("Pesquisar produto para movimentação"), "Cabo");
  await user.type(screen.getByLabelText("Pesquisar local para movimentação"), "Depósito");
  await user.click(screen.getByRole("button", { name: "Buscar opções" }));
  await waitFor(() => expect(screen.queryByText("Consultando disponibilidade…")).toBeNull());
  await user.click(screen.getByRole("button", { name: "Revisar movimentação" }));
  await user.click(screen.getByRole("button", { name: "Confirmar movimentação" }));
  expect(mutation).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Movimentação realizada com sucesso.")).toBeNull();
  expect((screen.getByLabelText("Quantidade") as HTMLInputElement).value).toBe("3");
  resolver(Response.json({}));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("status").textContent).toContain("Movimentação realizada com sucesso.");
  expect(screen.getAllByText("Movimentação realizada com sucesso.")).toHaveLength(1);
  expect(screen.getByText("Movimentação realizada com sucesso.").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(screen.queryByText("Operação confirmada.")).toBeNull();
  for (const label of ["Produto", "Local de origem", "Local de destino", "Quantidade",
    "Observação (opcional)", "Pesquisar produto para movimentação", "Pesquisar local para movimentação"]) {
    expect((within(screen.getByRole("tabpanel", { name: "Movimentação entre Locais" })).getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value).toBe("");
  }
  expect(screen.getByText("Selecione um produto e um local para consultar a disponibilidade.")).toBeTruthy();
});

test("atalho preserva produto e origem, revisão não envia e resultado incerto conserva chave", async () => {
  let resolver: (r: Response) => void = () => {};
  const bodies: Record<string, unknown>[] = [];
  mockBackend(async (_url, body) => {
    bodies.push(body);
    if (bodies.length === 1)
      return new Promise<Response>((resolve) => {
        resolver = resolve;
      });
    return Response.json({}, { status: 503 });
  });
  const user = userEvent.setup();
  render(
    <LocaisScreen
      administrador={false}
      filialVinculada={filial}
      inicial={{ aba: "saldos" }}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Movimentar" }));
  expect(
    (screen.getByRole("combobox", { name: "Produto" }) as HTMLSelectElement)
      .value,
  ).toBe(filial);
  expect(
    (screen.getByLabelText("Local de origem") as HTMLSelectElement).value,
  ).toBe(protegido.id);
  await user.selectOptions(screen.getByLabelText("Local de destino"), local.id);
  await waitFor(() =>
    expect(screen.queryByText("Consultando disponibilidade…")).toBeNull(),
  );
  await user.click(
    screen.getByRole("button", { name: "Revisar movimentação" }),
  );
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(bodies).toHaveLength(0);
  await user.dblClick(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  await waitFor(() => expect(bodies).toHaveLength(1));
  resolver(Response.json({}, { status: 503 }));
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Confirmar movimentação",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[0].chaveIdempotencia).toBe(bodies[1].chaveIdempotencia);
  await waitFor(() => expect((screen.getByRole("button", { name: "Voltar e editar" }) as HTMLButtonElement).disabled).toBe(false));
  await user.click(screen.getByRole("button", { name: "Voltar e editar" }));
  expect((screen.getByRole("combobox", { name: "Produto" }) as HTMLSelectElement).value).toBe(filial);
  expect((screen.getByLabelText("Local de origem") as HTMLSelectElement).value).toBe(protegido.id);
  expect((screen.getByLabelText("Local de destino") as HTMLSelectElement).value).toBe(local.id);
  expect((screen.getByLabelText("Quantidade") as HTMLInputElement).value).toBe("1");
  expect(screen.queryByText("Movimentação realizada com sucesso.")).toBeNull();
});

test("correção abre fluxo com produto preservado e justificativa obrigatória sem alterar original", async () => {
  const bodies: Record<string, unknown>[] = [];
  mockBackend(async (_url, body) => {
    bodies.push(body);
    return Response.json({});
  });
  const user = userEvent.setup();
  render(
    <LocaisScreen
      administrador={false}
      filialVinculada={filial}
      inicial={{ aba: "historico" }}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Detalhes" }));
  expect(
    within(screen.getByRole("dialog")).getByText(movimento.id),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Fechar detalhes" }));
  await user.click(screen.getByRole("button", { name: /Mais ações para movimentação de Cabo/ }));
  await user.click(screen.getByRole("menuitem", { name: "Corrigir movimentação" }));
  expect(
    (screen.getByRole("combobox", { name: "Produto" }) as HTMLSelectElement)
      .disabled,
  ).toBe(true);
  expect(
    (screen.getByLabelText("Local de origem") as HTMLSelectElement).value,
  ).toBe(protegido.id);
  await user.click(
    screen.getByRole("button", { name: "Revisar movimentação" }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.type(
    screen.getByLabelText("Justificativa da correção"),
    "Conferência física",
  );
  await waitFor(() =>
    expect(screen.queryByText("Consultando disponibilidade…")).toBeNull(),
  );
  await user.click(
    screen.getByRole("button", { name: "Revisar movimentação" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject({
    produtoId: filial,
    origemLocalId: protegido.id,
    destinoLocalId: local.id,
    quantidade: 2,
    movimentoOriginalId: movimento.id,
    justificativa: "Conferência física",
  });
});

test("pesquisar destino mantém origem e produto mesmo fora das novas opções", async () => {
  const backend = mockBackend();
  const original = backend.getMockImplementation()!;
  backend.mockImplementation(async (input, init) => {
    const url = new URL(input, "http://localhost");
    if (
      url.pathname.endsWith("/locais") &&
      url.searchParams.get("busca") === "Depósito"
    )
      return Response.json(pagina([local]));
    return original(input, init);
  });
  const user = userEvent.setup();
  render(
    <LocaisScreen
      administrador={false}
      filialVinculada={filial}
      inicial={{ aba: "saldos" }}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Movimentar" }));
  await user.click(screen.getByText("Refinar opções de produto e local"));
  await user.type(
    screen.getByLabelText("Pesquisar local para movimentação"),
    "Depósito",
  );
  await user.click(screen.getByRole("button", { name: "Buscar opções" }));
  await waitFor(() =>
    expect(
      backend.mock.calls.some(
        ([input]) =>
          new URL(input, "http://localhost").searchParams.get("busca") ===
          "Depósito",
      ),
    ).toBe(true),
  );
  expect(
    (screen.getByLabelText("Local de origem") as HTMLSelectElement).value,
  ).toBe(protegido.id);
  await user.selectOptions(screen.getByLabelText("Local de destino"), local.id);
  expect(
    (screen.getByRole("combobox", { name: "Produto" }) as HTMLSelectElement)
      .value,
  ).toBe(filial);
});

test("produtos por unidades permanecem indisponíveis para movimento entre locais", async () => {
  const backend = mockBackend();
  const original = backend.getMockImplementation()!;
  backend.mockImplementation(async (input, init) =>
    input.includes("/produtos")
      ? Response.json(
          pagina([
            { id: filial, nome: "Telefone", controleEstoque: "UNIDADES" },
          ]),
        )
      : original(input, init),
  );
  render(
    <LocaisScreen
      administrador={false}
      filialVinculada={filial}
      inicial={{ aba: "movimentacao" }}
    />,
  );
  const option = await screen.findByRole("option", {
    name: "Telefone · Por unidades",
  });
  expect((option as HTMLOptionElement).disabled).toBe(true);
});

test("links legados de locais preservam produto no histórico e novas URLs preservam filtros vazios", async () => {
  const backend = mockBackend();
  const view = render(
    <LocaisScreen
      administrador={false}
      filialVinculada={filial}
      inicial={{ produtoId: filial, localId: local.id, aba: "historico" }}
    />,
  );
  await waitFor(() =>
    expect(
      backend.mock.calls.some(([input]) => {
        const url = new URL(input, "http://localhost");
        return (
          url.pathname.endsWith("/movimentos") &&
          url.searchParams.get("produtoId") === filial &&
          url.searchParams.get("localId") === local.id
        );
      }),
    ).toBe(true),
  );
  view.unmount();
  backend.mockClear();
  render(
    <LocaisScreen
      administrador={false}
      filialVinculada={filial}
      inicial={{
        filtrosSeparados: "1",
        produtoId: filial,
        localId: local.id,
        aba: "historico",
      }}
    />,
  );
  await waitFor(() =>
    expect(
      backend.mock.calls.some(([input]) => {
        const url = new URL(input, "http://localhost");
        return (
          url.pathname.endsWith("/movimentos") &&
          !url.searchParams.has("produtoId") &&
          !url.searchParams.has("localId")
        );
      }),
    ).toBe(true),
  );
  expect(
    (screen.getByLabelText("Produto do histórico") as HTMLSelectElement).value,
  ).toBe("");
});

test("link de distribuição preenche produto e origem sem enviar movimento", async () => {
  const mutation = vi.fn(async () => Response.json({}));
  mockBackend(mutation);
  render(
    <LocaisScreen
      administrador={false}
      filialVinculada={filial}
      inicial={{
        aba: "movimentacao",
        moverProdutoId: filial,
        origemLocalId: protegido.id,
      }}
    />,
  );
  await screen.findByRole("option", { name: "Cabo" });
  expect(
    (screen.getByRole("combobox", { name: "Produto" }) as HTMLSelectElement)
      .value,
  ).toBe(filial);
  expect(
    (screen.getByLabelText("Local de origem") as HTMLSelectElement).value,
  ).toBe(protegido.id);
  expect(mutation).not.toHaveBeenCalled();
});

function render(ui: ReactElement) {
  return renderView(ui, { wrapper: ToastProvider });
}


test("separa o físico do saldo livre e impede movimento sem disponibilidade", () => {
  renderView(<DistributionTable items={[{ ...saldo, reservado: 10, disponivel: 0 }]} onMove={vi.fn()} canMove={() => true} />);
  expect(screen.getAllByText("10")).toHaveLength(2);
  expect(screen.getByText("0")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Movimentar" }).hasAttribute("disabled")).toBe(true);
});
