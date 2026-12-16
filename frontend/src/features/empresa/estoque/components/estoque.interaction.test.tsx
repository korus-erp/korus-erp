import type { ReactElement } from "react";
import { ToastProvider } from "@/components/ui/toast";
import {
  act,
  cleanup,
  render as renderView,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { EstoqueScreen } from "./estoque-screen";
import { MovimentoForm } from "./movimento-form";
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const local = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  codigo: "NAO_ALOCADO",
  descricao: "Não alocado",
  ativo: true,
  protegido: true,
};
const produto = {
  id: empresa,
  nome: "Cabo",
  controleEstoque: "QUANTIDADE" as const,
};
const telefone = {
  id: filial,
  nome: "Telefone",
  controleEstoque: "UNIDADES" as const,
};
const pagina = (itens: unknown[], total = itens.length, p = 1) => ({
  itens,
  total,
  pagina: p,
  limite: 20,
});
function backend(
  mutation: (body: Record<string, unknown>) => Promise<Response> = async () =>
    Response.json({}, { status: 201 }),
) {
  const request = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost:3000");
    if (init?.method === "POST") return mutation(JSON.parse(String(init.body)));
    if (url.pathname.endsWith("/produtos"))
      return Response.json(pagina([produto, telefone]));
    if (url.pathname.includes("reconciliacao"))
      return Response.json({ produtoId: telefone.id, coerente: true });
    if (url.pathname.includes("unidades-fisicas"))
      return Response.json(pagina([]));
    if (url.pathname.endsWith("/locais"))
      return Response.json(
        pagina([
          local,
          {
            ...local,
            id: empresa,
            codigo: "I",
            descricao: "Inativo",
            ativo: false,
          },
        ]),
      );
    if (url.pathname.endsWith("/saldos")) return Response.json(pagina([]));
    return Response.json(pagina([]));
  });
  vi.stubGlobal("fetch", request);
  return request;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.replace.mockReset();
});

test("preserva escolha explícita de Todas as filiais ao sincronizar filtros", async () => {
  const request = backend();
  render(<EstoqueScreen empresaId={empresa} administrador filialVinculada={null} inicial={{ contextoFiliais: "todas" }} />);
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  expect(new URL(String(router.replace.mock.calls.at(-1)?.[0]), "http://localhost").searchParams.get("contextoFiliais")).toBe("todas");
  expect(request).not.toHaveBeenCalled();
});
test("trocar de unidades para quantidade durante consulta pendente libera o formulário", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (input, init) =>
    input.includes("unidades-fisicas") || input.includes("reconciliacao")
      ? new Promise<Response>(() => {})
      : original(input, init),
  );
  const user = userEvent.setup();
  render(
    <MovimentoForm
      empresaId={empresa}
      filialId={filial}
      produtos={[produto, telefone]}
      locais={[local]}
      onSaved={vi.fn()}
    />,
  );
  await user.selectOptions(
    form().getByLabelText("Produto da movimentação"),
    telefone.id,
  );
  const loadingStatus = await screen.findByRole("status", {
    name: "Consultando unidades e conferência…",
  });
  expect(loadingStatus.querySelector(".animate-spin")).not.toBeNull();
  expect(
    screen.getByText("Consultando unidades e conferência…").className,
  ).toBe("sr-only");
  await user.selectOptions(
    form().getByLabelText("Produto da movimentação"),
    produto.id,
  );
  expect(
    (
      form().getByRole("button", {
        name: "Revisar movimentação",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});
test("pesquisa preserva produto e local preenchidos; diálogo suporta teclado e devolve foco", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (input, init) => {
    const url = new URL(input, "http://localhost");
    if (url.searchParams.has("busca")) return Response.json(pagina([]));
    return original(input, init);
  });
  const user = userEvent.setup();
  render(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
    />,
  );
  if (screen.queryByRole("tab", { name: "Registrar movimentação" }))
    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Registrar movimentação" }));
  await within(form().getByLabelText("Produto da movimentação")).findByRole(
    "option",
    { name: "Cabo" },
  );
  await preencherEntrada(user);
  const filtros = within(screen.getByRole("form", { name: "Filtrar estoque" }));
  await user.type(
    filtros.getByLabelText("Pesquisar produto"),
    "Sem correspondência",
  );
  await user.type(filtros.getByLabelText("Pesquisar local"), "Outro local");
  await user.click(filtros.getByRole("button", { name: "Buscar" }));
  await waitFor(() =>
    expect(
      request.mock.calls.some(
        ([input]) =>
          new URL(input, "http://localhost").searchParams.get("busca") ===
          "Sem correspondência",
      ),
    ).toBe(true),
  );
  expect(
    (form().getByLabelText("Produto da movimentação") as HTMLSelectElement)
      .value,
  ).toBe(produto.id);
  expect(
    (form().getByLabelText("Local de destino físico") as HTMLSelectElement)
      .value,
  ).toBe(local.id);
  const trigger = form().getByRole("button", { name: "Revisar movimentação" });
  trigger.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("dialog")).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(trigger);
  expect(request.mock.calls.some(([, init]) => init?.method === "POST")).toBe(
    false,
  );
});
function form() {
  return within(screen.getByRole("form", { name: "Registrar movimentação" }));
}

test.each(["Produto da movimentação", "Local de destino físico"])(
  "limpar %s durante consulta pendente encerra o carregamento de disponibilidade",
  async (campo) => {
    let responder!: (response: Response) => void;
    const pendente = new Promise<Response>((resolve) => {
      responder = resolve;
    });
    vi.stubGlobal("fetch", vi.fn(() => pendente));
    const user = userEvent.setup();
    render(
      <MovimentoForm
        empresaId={empresa}
        filialId={filial}
        produtos={[produto]}
        locais={[local]}
        onSaved={vi.fn()}
      />,
    );
    await user.selectOptions(
      form().getByLabelText("Produto da movimentação"),
      produto.id,
    );
    await user.selectOptions(
      form().getByLabelText("Local de destino físico"),
      local.id,
    );
    await screen.findByRole("status", { name: "Consultando disponibilidade…" });

    await user.selectOptions(form().getByLabelText(campo), "");
    await waitFor(() =>
      expect(
        screen.queryByRole("status", { name: "Consultando disponibilidade…" }),
      ).toBeNull(),
    );
    expect(
      screen.getByText("Selecione um produto e um local para consultar a disponibilidade."),
    ).toBeTruthy();

    await act(async () => {
      responder(
        Response.json(
          pagina([{
            produtoId: produto.id,
            classificacao: "PROPRIO_LOJA",
            disponivel: 7,
          }]),
        ),
      );
      await pendente;
    });
    expect(
      screen.getByText("Selecione um produto e um local para consultar a disponibilidade."),
    ).toBeTruthy();
  },
);

test.each(["Produto da movimentação", "Local de destino físico"])(
  "limpar %s após falha remove o erro de disponibilidade",
  async (campo) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({}, { status: 503 })),
    );
    const user = userEvent.setup();
    render(
      <MovimentoForm
        empresaId={empresa}
        filialId={filial}
        produtos={[produto]}
        locais={[local]}
        onSaved={vi.fn()}
      />,
    );
    await user.selectOptions(
      form().getByLabelText("Produto da movimentação"),
      produto.id,
    );
    await user.selectOptions(
      form().getByLabelText("Local de destino físico"),
      local.id,
    );
    await screen.findByText("Não foi possível consultar a disponibilidade.");
    await user.selectOptions(form().getByLabelText(campo), "");
    await waitFor(() =>
      expect(
        screen.queryByText("Não foi possível consultar a disponibilidade."),
      ).toBeNull(),
    );
    expect(
      screen.getByText("Selecione um produto e um local para consultar a disponibilidade."),
    ).toBeTruthy();
  },
);
async function preencherEntrada(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(
    form().getByLabelText("Produto da movimentação"),
    produto.id,
  );
  await user.selectOptions(
    form().getByLabelText("Local de destino físico"),
    local.id,
  );
  await user.type(form().getByLabelText("Origem da operação"), "Compra NF 10");
}
test("estoque mobile usa seletor e cards, preservando movimentação ao trocar de seção", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  backend();
  const user = userEvent.setup();
  render(<EstoqueScreen empresaId={empresa} administrador={false} filialVinculada={filial} />);
  const sections = screen.getByRole("combobox", { name: "Seções de estoque" });
  await user.selectOptions(sections, "registro");
  await within(form().getByLabelText("Produto da movimentação")).findByRole("option", { name: "Cabo" });
  await preencherEntrada(user);
  await user.selectOptions(sections, "saldos");
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByRole("list", { name: "Saldos de estoque" })).toBeTruthy();
  await user.selectOptions(sections, "registro");
  expect(form().getByLabelText("Produto da movimentação")).toHaveProperty("value", produto.id);
  expect(form().getByLabelText("Origem da operação")).toHaveProperty("value", "Compra NF 10");
});

test.each(["ENTRADA", "SAIDA", "AJUSTE"])("confirma %s e restaura todos os campos ao estado de entrada da tela", async (tipo) => {
  backend();
  const saved = vi.fn();
  const user = userEvent.setup();
  render(<MovimentoForm empresaId={empresa} filialId={filial} produtos={[produto]} locais={[local]} onSaved={saved} />);
  const initialValues = Array.from(screen.getByRole("form", { name: "Registrar movimentação" }).querySelectorAll("input, select, textarea"), element => (element as HTMLInputElement).value);
  await user.selectOptions(form().getByLabelText("Produto da movimentação"), produto.id);
  await user.selectOptions(form().getByLabelText("Tipo de movimentação"), tipo);
  await user.selectOptions(form().getByLabelText(/Local (de destino físico|de origem físico|afetado)/), local.id);
  await user.clear(form().getByLabelText("Quantidade"));
  await user.type(form().getByLabelText("Quantidade"), "3");
  if (tipo !== "SAIDA") await user.type(form().getByLabelText("Origem da operação"), "Compra NF 20");
  if (tipo !== "ENTRADA") await user.type(form().getByLabelText("Destino da operação"), "Destino informado");
  if (tipo === "AJUSTE") {
    await user.selectOptions(form().getByLabelText("Sentido do ajuste"), "REDUCAO");
    await user.type(form().getByLabelText("Justificativa do ajuste"), "Conferência física");
  }
  if (tipo === "ENTRADA") await user.type(form().getByLabelText("Custo unitário (opcional)"), "12,50");
  await user.type(form().getByLabelText("Observação (opcional)"), "Observação preenchida");
  await user.click(form().getByRole("button", { name: "Revisar movimentação" }));
  await user.click(screen.getByRole("button", { name: "Confirmar movimentação" }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(screen.queryByRole("dialog")).toBeNull();
  const finalValues = Array.from(screen.getByRole("form", { name: "Registrar movimentação" }).querySelectorAll("input, select, textarea"), element => (element as HTMLInputElement).value);
  expect(finalValues).toEqual(initialValues);
  expect(screen.getByText("Selecione um produto e um local para consultar a disponibilidade.")).toBeTruthy();
});

test("sem filial não consulta; operacional usa filial vinculada mesmo com URL manipulada", async () => {
  const request = backend();
  const view = render(
    <EstoqueScreen empresaId={empresa} administrador filialVinculada={null} />,
  );
  expect(
    screen.getByText("Selecione uma filial para consultar o estoque"),
  ).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  view.rerender(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
      inicial={{ filialId: empresa }}
    />,
  );
  await userEvent
    .setup()
    .click(screen.getByRole("tab", { name: "Registrar movimentação" }));
  await within(form().getByLabelText("Produto da movimentação")).findByRole(
    "option",
    { name: "Cabo" },
  );
  expect(
    request.mock.calls.every(
      ([url]) =>
        new URL(url, "http://localhost").searchParams.get("filialId") ===
        filial,
    ),
  ).toBe(true);
});
test("local exige escolha explícita, inativos não são oferecidos e revisão não envia", async () => {
  const request = backend();
  const user = userEvent.setup();
  render(
    <MovimentoForm
      empresaId={empresa}
      filialId={filial}
      produtos={[produto]}
      locais={[local, { ...local, id: empresa, ativo: false }]}
      onSaved={vi.fn()}
    />,
  );
  const select = form().getByLabelText(
    "Local de destino físico",
  ) as HTMLSelectElement;
  expect(select.value).toBe("");
  expect(select.options).toHaveLength(2);
  await preencherEntrada(user);
  await user.click(
    form().getByRole("button", { name: "Revisar movimentação" }),
  );
  expect(screen.getByRole("dialog")).toBeTruthy();
  const revisao = within(screen.getByRole("dialog"));
  expect(
    revisao.getByRole("region", { name: "Resumo da movimentação" }),
  ).toBeTruthy();
  expect(revisao.getByRole("heading", { name: "Cabo" })).toBeTruthy();
  expect(revisao.getByText("Entrada manual")).toBeTruthy();
  expect(
    revisao.getByText("Esta operação aumenta o saldo disponível em 1 unidade."),
  ).toBeTruthy();
  expect(revisao.getByText("Compra NF 10")).toBeTruthy();
  expect(revisao.queryByText("ENTRADA")).toBeNull();
  expect(request.mock.calls.some(([, init]) => init?.method === "POST")).toBe(
    false,
  );
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  await screen.findByRole("button", { name: "Fechar aviso: Operação concluída" });
  expect(
    JSON.parse(
      String(
        request.mock.calls.filter(([, init]) => init?.method === "POST")[0][1]
          ?.body,
      ),
    ),
  ).toMatchObject({
    localId: local.id,
    origem: "Compra NF 10",
    quantidade: 1,
    tipo: "ENTRADA",
  });
});
test("falha preserva campos e retry conserva chave, impede envio duplicado", async () => {
  let resolver: (response: Response) => void = () => {};
  const request = backend(
    () =>
      new Promise((resolve) => {
        resolver = resolve;
      }),
  );
  const user = userEvent.setup();
  render(
    <MovimentoForm
      empresaId={empresa}
      filialId={filial}
      produtos={[produto]}
      locais={[local]}
      onSaved={vi.fn()}
    />,
  );
  await preencherEntrada(user);
  await user.click(
    form().getByRole("button", { name: "Revisar movimentação" }),
  );
  await user.dblClick(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  expect(
    request.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(1);
  const primeiro = JSON.parse(
    String(
      request.mock.calls.filter(([, init]) => init?.method === "POST")[0][1]
        ?.body,
    ),
  );
  resolver(Response.json({}, { status: 503 }));
  await within(screen.getByRole("dialog")).findByRole("alert");
  await user.click(
    screen.getByRole("button", { name: "Voltar ao formulário" }),
  );
  expect(
    (form().getByLabelText("Origem da operação") as HTMLInputElement).value,
  ).toBe("Compra NF 10");
  expect(
    (form().getByLabelText("Local de destino físico") as HTMLSelectElement)
      .value,
  ).toBe(local.id);
  await user.click(
    form().getByRole("button", { name: "Revisar movimentação" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  expect(
    JSON.parse(
      String(
        request.mock.calls.filter(([, init]) => init?.method === "POST")[1][1]
          ?.body,
      ),
    ),
  ).toEqual(primeiro);
  resolver(Response.json({}, { status: 201 }));
  await screen.findByRole("button", { name: "Fechar aviso: Operação concluída" });
});
test("saída mostra insuficiência na origem sem perder local, destino e quantidade", async () => {
  backend(async () => Response.json({}, { status: 409 }));
  const user = userEvent.setup();
  render(
    <MovimentoForm
      empresaId={empresa}
      filialId={filial}
      produtos={[produto]}
      locais={[local]}
      onSaved={vi.fn()}
    />,
  );
  await user.selectOptions(
    form().getByLabelText("Tipo de movimentação"),
    "SAIDA",
  );
  await user.selectOptions(
    form().getByLabelText("Produto da movimentação"),
    produto.id,
  );
  await user.selectOptions(
    form().getByLabelText("Local de origem físico"),
    local.id,
  );
  await user.type(form().getByLabelText("Destino da operação"), "Consumo");
  await user.click(
    form().getByRole("button", { name: "Revisar movimentação" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  expect((await within(screen.getByRole("dialog")).findByRole("alert")).textContent).toContain("saldo no local de origem");
  await user.click(
    screen.getByRole("button", { name: "Voltar ao formulário" }),
  );
  expect(
    (form().getByLabelText("Local de origem físico") as HTMLSelectElement)
      .value,
  ).toBe(local.id);
  expect(
    (form().getByLabelText("Destino da operação") as HTMLInputElement).value,
  ).toBe("Consumo");
});
test("ajuste exige justificativa e classificação terceiros não envia local interno", async () => {
  const request = backend();
  const user = userEvent.setup();
  render(
    <MovimentoForm
      empresaId={empresa}
      filialId={filial}
      produtos={[produto]}
      locais={[local]}
      onSaved={vi.fn()}
    />,
  );
  await user.selectOptions(
    form().getByLabelText("Produto da movimentação"),
    produto.id,
  );
  await user.selectOptions(
    form().getByLabelText("Tipo de movimentação"),
    "AJUSTE",
  );
  await user.selectOptions(
    form().getByLabelText("Classificação da movimentação"),
    "PROPRIO_TERCEIRO",
  );
  expect(form().queryByLabelText("Local afetado")).toBeNull();
  await user.click(
    form().getByRole("button", { name: "Revisar movimentação" }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.type(
    form().getByLabelText("Justificativa do ajuste"),
    "Contagem física",
  );
  await user.click(
    form().getByRole("button", { name: "Revisar movimentação" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  await screen.findByRole("button", { name: "Fechar aviso: Operação concluída" });
  const body = JSON.parse(
    String(
      request.mock.calls.filter(([, init]) => init?.method === "POST")[0][1]
        ?.body,
    ),
  );
  expect(body).toMatchObject({
    tipo: "AJUSTE",
    sentido: "AUMENTO",
    classificacao: "PROPRIO_TERCEIRO",
    justificativa: "Contagem física",
  });
  expect(body).not.toHaveProperty("localId");
});
test("filtros e paginação são enviados às consultas e preservados na URL", async () => {
  const request = backend();
  const user = userEvent.setup();
  render(
    <EstoqueScreen
      empresaId={empresa}
      administrador
      filialVinculada={null}
      inicial={{
        filialId: filial,
        pagina: "2",
        historicoPagina: "3",
        localPagina: "4",
      }}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText("Carregando estoque e histórico…")).toBeNull(),
  );
  const filtros = within(screen.getByRole("form", { name: "Filtrar estoque" }));
  await user.selectOptions(filtros.getByLabelText("Filtrar local"), local.id);
  await user.selectOptions(
    filtros.getByLabelText("Filtrar produto"),
    produto.id,
  );
  await user.click(filtros.getByRole("button", { name: "Buscar" }));
  await waitFor(() => {
    for (const resource of ["saldos"])
      expect(
        request.mock.calls.some(([input]) => {
          const url = new URL(input, "http://localhost");
          return (
            url.pathname === `/api/empresa/estoque/${resource}` &&
            url.searchParams.get("localId") === local.id &&
            url.searchParams.get("produtoId") === produto.id &&
            url.searchParams.get("pagina") === "1"
          );
        }),
      ).toBe(true);
    expect(router.replace.mock.calls.at(-1)?.[0]).toContain(
      "historicoPagina=3",
    );
  });
});
test("histórico apresenta nome do responsável na tabela e no detalhe, sem expor seu UUID", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  const atorUsuarioId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  request.mockImplementation(async (input, init) => input.includes("estoque/movimentos")
    ? Response.json(pagina([{
      id: "99999999-9999-4999-8999-999999999999", produtoId: produto.id, produto: { nome: "Cabo" },
      tipo: "ENTRADA", sentido: "AUMENTO", classificacao: "PROPRIO_LOJA", quantidade: 1,
      localId: local.id, local: "Não alocado", origem: "Compra", destino: null,
      justificativa: null, observacao: null, ocorridoEm: "2026-10-24T12:00:00Z",
      atorUsuarioId, responsavel: "Maria do Estoque", disponivelAnterior: 0, disponivelPosterior: 1, unidadesIds: [],
    }])) : original(input, init));
  const user = userEvent.setup();
  render(<EstoqueScreen empresaId={empresa} administrador={false} filialVinculada={filial} />);
  await user.click(screen.getByRole("tab", { name: "Histórico" }));
  expect(await screen.findByRole("cell", { name: "Maria do Estoque" })).toBeTruthy();
  expect(screen.queryByText(atorUsuarioId)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Detalhes" }));
  expect(within(screen.getByRole("dialog")).getByText("Maria do Estoque")).toBeTruthy();
  expect(screen.queryByText(atorUsuarioId)).toBeNull();
});

test("histórico distingue legado sem local, descrição atual e terceiros", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (url, init) => {
    if (url.includes("estoque/movimentos"))
      return Response.json(
        pagina([
          {
            id: "1",
            produtoId: produto.id,
            produto: { nome: "Cabo" },
            tipo: "ENTRADA",
            classificacao: "PROPRIO_LOJA",
            local: null,
            ocorridoEm: "2026-10-24T12:00:00Z",
          },
          {
            id: "2",
            produtoId: produto.id,
            tipo: "SAIDA",
            classificacao: "PROPRIO_LOJA",
            local: "Prateleira atual",
            ocorridoEm: "2026-10-24T12:00:00Z",
          },
          {
            id: "3",
            produtoId: produto.id,
            tipo: "AJUSTE",
            classificacao: "PROPRIO_TERCEIRO",
            local: null,
            ocorridoEm: "2026-10-24T12:00:00Z",
          },
        ]),
      );
    return original(url, init);
  });
  render(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
    />,
  );
  await userEvent.setup().click(screen.getByRole("tab", { name: "Histórico" }));
  const historico = within(
    screen.getByRole("table", { name: "Histórico de estoque" }),
  );
  expect(await historico.findByText("Local não registrado")).toBeTruthy();
  expect(historico.getByText("Prateleira atual")).toBeTruthy();
  expect(historico.getByText("Sem local interno")).toBeTruthy();
});
test("unidades exigem conferência e seleção explícita, quantidade acompanha seleção", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  const user = userEvent.setup();
  const unidade = {
    id: empresa,
    empresaId: empresa,
    filialId: filial,
    produtoId: telefone.id,
    imeis: [],
    createdAt: "2026-10-24T12:00:00Z",
    conferida: true,
    classificacaoAtual: null,
    localAtualId: null,
  };
  request.mockImplementation(async (url, init) =>
    url.includes("unidades-fisicas")
      ? Response.json(pagina([unidade]))
      : original(url, init),
  );
  render(
    <MovimentoForm
      empresaId={empresa}
      filialId={filial}
      produtos={[telefone]}
      locais={[local]}
      onSaved={vi.fn()}
    />,
  );
  await user.selectOptions(
    form().getByLabelText("Produto da movimentação"),
    telefone.id,
  );
  await user.selectOptions(
    form().getByLabelText("Local de destino físico"),
    local.id,
  );
  await user.type(form().getByLabelText("Origem da operação"), "Compra");
  const checkbox = await screen.findByRole("checkbox");
  expect(
    (
      form().getByRole("button", {
        name: "Revisar movimentação",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  await user.click(checkbox);
  await user.click(
    form().getByRole("button", { name: "Revisar movimentação" }),
  );
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  await screen.findByRole("button", { name: "Fechar aviso: Operação concluída" });
  const mutation = request.mock.calls.find(
    ([, init]) => init?.method === "POST",
  );
  expect(JSON.parse(String(mutation?.[1]?.body))).toMatchObject({
    unidadesIds: [empresa],
    quantidade: 1,
    localId: local.id,
  });
});
test("divergência bloqueia movimentos por unidades sem criar identidades", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  const user = userEvent.setup();
  request.mockImplementation(async (url, init) =>
    url.includes("reconciliacao")
      ? Response.json({ produtoId: telefone.id, coerente: false })
      : original(url, init),
  );
  render(
    <MovimentoForm
      empresaId={empresa}
      filialId={filial}
      produtos={[telefone]}
      locais={[local]}
      onSaved={vi.fn()}
    />,
  );
  await user.selectOptions(
    form().getByLabelText("Produto da movimentação"),
    telefone.id,
  );
  await screen.findByText(/conferência está divergente/);
  expect(
    (
      form().getByRole("button", {
        name: "Revisar movimentação",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(request.mock.calls.some(([, init]) => init?.method === "POST")).toBe(
    false,
  );
});

test("links legados preservam filtros compartilhados e links novos mantêm histórico independente após recarga", async () => {
  const request = backend();
  const view = render(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
      inicial={{
        produtoId: produto.id,
        localId: local.id,
        tipo: "ENTRADA",
        classificacao: "PROPRIO_LOJA",
      }}
    />,
  );
  await waitFor(() =>
    expect(
      request.mock.calls.some(([input]) => {
        const url = new URL(input, "http://localhost");
        return (
          url.pathname.endsWith("estoque/movimentos") &&
          url.searchParams.get("tipo") === "ENTRADA" &&
          url.searchParams.get("produtoId") === produto.id &&
          url.searchParams.get("localId") === local.id
        );
      }),
    ).toBe(true),
  );
  view.unmount();
  request.mockClear();
  render(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
      inicial={{
        filtrosSeparados: "1",
        produtoId: produto.id,
        localId: local.id,
        aba: "historico",
      }}
    />,
  );
  await waitFor(() =>
    expect(
      request.mock.calls.some(([input]) => {
        const url = new URL(input, "http://localhost");
        return (
          url.pathname.endsWith("estoque/movimentos") &&
          !url.searchParams.has("produtoId") &&
          !url.searchParams.has("localId")
        );
      }),
    ).toBe(true),
  );
  expect(
    (screen.getByLabelText("Filtrar produto") as HTMLSelectElement).value,
  ).toBe("");
  expect(router.replace.mock.calls.at(-1)?.[0]).toContain("filtrosSeparados=1");
});

test("resumos usam totais da consulta autorizada sem contar apenas as opções da página", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (input, init) => {
    const url = new URL(input, "http://localhost");
    if (
      url.searchParams.get("limite") === "1" &&
      url.pathname.endsWith("/produtos")
    )
      return Response.json(pagina([produto], 247));
    if (
      url.searchParams.get("limite") === "1" &&
      url.pathname.endsWith("/locais")
    )
      return Response.json(pagina([local], 126));
    return original(input, init);
  });
  render(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
    />,
  );
  const resumo = within(screen.getByLabelText("Resumo da filial"));
  await resumo.findByText("247");
  expect(resumo.getByText("126")).toBeTruthy();
  expect(
    request.mock.calls.some(([input]) => {
      const url = new URL(input, "http://localhost");
      return (
        url.pathname.endsWith("/locais") &&
        url.searchParams.get("ativo") === "true" &&
        url.searchParams.get("limite") === "1"
      );
    }),
  ).toBe(true);
});

test("distribuição oferece link de movimentação com produto e origem preenchidos", async () => {
  const request = backend();
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (input, init) =>
    new URL(input, "http://localhost").pathname === "/api/empresa/locais/saldos"
      ? Response.json(
          pagina([
            {
              produtoId: produto.id,
              localId: local.id,
              produto: produto.nome,
              local: local.descricao,
              quantidade: 9,
              reservado: 2,
              disponivel: 7,
            },
          ]),
        )
      : original(input, init),
  );
  render(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
      inicial={{ aba: "distribuicao" }}
    />,
  );
  const link = await screen.findByRole("link", { name: "Movimentar" });
  const url = new URL(link.getAttribute("href")!, "http://localhost");
  expect(url.pathname).toBe("/app/locais");
  expect(url.searchParams.get("moverProdutoId")).toBe(produto.id);
  expect(url.searchParams.get("origemLocalId")).toBe(local.id);
  expect(url.searchParams.get("aba")).toBe("movimentacao");
});

function render(ui: ReactElement) {
  return renderView(ui, { wrapper: ToastProvider });
}
