import {
  cleanup,
  render,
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
  await screen.findByText("Consultando unidades e conferência…");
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
      within(filtros.getByLabelText("Filtrar produto")).queryByRole("option", {
        name: "Cabo",
      }),
    ).toBeNull(),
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
test("sem filial não consulta; operacional usa filial vinculada mesmo com URL manipulada", async () => {
  const request = backend();
  const view = render(
    <EstoqueScreen empresaId={empresa} administrador filialVinculada={null} />,
  );
  expect(screen.getByText(/Selecione uma filial na navegação/)).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  view.rerender(
    <EstoqueScreen
      empresaId={empresa}
      administrador={false}
      filialVinculada={filial}
      inicial={{ filialId: empresa }}
    />,
  );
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
  expect(revisao.getByRole("region", { name: "Resumo da movimentação" })).toBeTruthy();
  expect(revisao.getByRole("heading", { name: "Cabo" })).toBeTruthy();
  expect(revisao.getByText("Entrada manual")).toBeTruthy();
  expect(revisao.getByText("Esta operação aumenta o saldo disponível em 1 unidade.")).toBeTruthy();
  expect(revisao.getByText("Compra NF 10")).toBeTruthy();
  expect(revisao.queryByText("ENTRADA")).toBeNull();
  expect(request).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", { name: "Confirmar movimentação" }),
  );
  await screen.findByRole("status");
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({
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
  expect(request).toHaveBeenCalledTimes(1);
  const primeiro = JSON.parse(String(request.mock.calls[0][1]?.body));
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
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual(primeiro);
  resolver(Response.json({}, { status: 201 }));
  await screen.findByRole("status");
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
  expect(
    await within(screen.getByRole("dialog")).findByText(
      /saldo no local de origem/,
    ),
  ).toBeTruthy();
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
  await screen.findByRole("status");
  const body = JSON.parse(String(request.mock.calls[0][1]?.body));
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
    for (const resource of ["saldos", "movimentos"])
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
      "historicoPagina=1",
    );
  });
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
  await screen.findByRole("status");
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
