import { useEffect, type ReactElement } from "react";
import { ToastProvider } from "@/components/ui/toast";
import {
  act,
  cleanup,
  render as renderView,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { FilialContextControl } from "./filial-context-control";
import { EmpresaShell } from "./empresa-shell";

const navigation = vi.hoisted(() => ({
  router: { replace: vi.fn() },
  searchParams: new URLSearchParams(),
  pathname: "/app/produtos",
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => navigation.router,
  useSearchParams: () => navigation.searchParams,
}));

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";

const unicaFilial = {
  usuarioId: "usuario-1",
  perfil: "ADMINISTRADOR" as const,
  empresaId,
  filialId: null,
  filiaisAtivas: [{ id: filialId, nome: "Matriz" }],
};

test.each([
  { query: "contextoFiliais=todas", value: "" },
  { query: `filialId=${filialId}`, value: filialId },
])("volta das configurações ao dashboard mantendo $query", async ({ query, value }) => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  navigation.pathname = "/app/dashboard";
  navigation.searchParams = new URLSearchParams(query);
  const user = userEvent.setup();
  const view = render(<EmpresaShell identity={unicaFilial}><p>Dashboard</p></EmpresaShell>);
  await user.click(screen.getByRole("button", { name: /Menu da conta/ }));
  const conta = screen.getByRole("menuitem", { name: "Configurações" });
  const accountUrl = new URL(conta.getAttribute("href")!, "http://localhost");
  await user.keyboard("{Escape}");
  navigation.pathname = accountUrl.pathname;
  navigation.searchParams = accountUrl.searchParams;
  view.rerender(<EmpresaShell identity={unicaFilial}><p>Minha conta</p></EmpresaShell>);
  const dashboard = screen.getByRole("link", { name: "Dashboard" });
  const dashboardUrl = new URL(dashboard.getAttribute("href")!, "http://localhost");
  navigation.pathname = dashboardUrl.pathname;
  navigation.searchParams = dashboardUrl.searchParams;
  view.rerender(<EmpresaShell identity={unicaFilial}><p>Visão geral</p></EmpresaShell>);
  expect(screen.queryByText("Selecionando contexto de filial…")).toBeNull();
  expect(screen.getByText("Visão geral")).toBeTruthy();
  expect((screen.getByRole("combobox", { name: "Contexto de filial" }) as HTMLSelectElement).value).toBe(value);
  expect(request).not.toHaveBeenCalled();
});

test("revalida a filial única ao revisitar uma URL que ainda não tem contexto", async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({
    scope: "FILIAL", access: "READ_WRITE", usuarioId: unicaFilial.usuarioId,
    perfil: unicaFilial.perfil, empresaId, filialId,
    state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" },
  }));
  vi.stubGlobal("fetch", request);
  navigation.pathname = "/app/dashboard";
  const page = <EmpresaShell identity={unicaFilial}><p>Visão geral</p></EmpresaShell>;
  const view = render(page);
  await waitFor(() => expect(navigation.router.replace).toHaveBeenCalledTimes(1));
  await screen.findAllByText(/Não foi possível aplicar o contexto de filial/);
  expect(screen.queryByText("Selecionando contexto de filial…")).toBeNull();
  navigation.pathname = "/app/minha-conta";
  view.rerender(<EmpresaShell identity={unicaFilial}><p>Minha conta</p></EmpresaShell>);
  navigation.pathname = "/app/dashboard";
  view.rerender(<EmpresaShell identity={unicaFilial}><p>Visão geral</p></EmpresaShell>);
  await waitFor(() => expect(navigation.router.replace).toHaveBeenCalledTimes(2));
  navigation.searchParams = new URLSearchParams({ filialId });
  view.rerender(page);
  expect(screen.queryByText("Selecionando contexto de filial…")).toBeNull();
});

test("resposta atrasada da troca manual não volta à tela anterior", async () => {
  let finish!: (response: Response) => void;
  const request = vi.fn<typeof fetch>(() => new Promise(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", request);
  navigation.pathname = "/app/dashboard";
  navigation.searchParams = new URLSearchParams("contextoFiliais=todas");
  const user = userEvent.setup();
  const view = render(<EmpresaShell identity={unicaFilial}><p>Visão geral</p></EmpresaShell>);
  await user.selectOptions(screen.getByRole("combobox", { name: "Contexto de filial" }), filialId);
  expect(request).toHaveBeenCalledOnce();
  navigation.pathname = "/app/caixas";
  view.rerender(<EmpresaShell identity={unicaFilial}><p>Conteúdo de Caixas</p></EmpresaShell>);
  await act(async () => finish(Response.json({
    scope: "FILIAL", access: "READ_WRITE", usuarioId: unicaFilial.usuarioId,
    perfil: unicaFilial.perfil, empresaId, filialId,
    state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" },
  })));
  expect(navigation.router.replace).not.toHaveBeenCalled();
  expect(screen.getByText("Conteúdo de Caixas")).toBeTruthy();
});

test("não monta nem consulta conteúdo consolidado antes de selecionar a única filial", async () => {
  let finish: (response: Response) => void = () => {};
  const request = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", request);
  const loaded = vi.fn();
  function Content() { useEffect(() => { loaded(navigation.searchParams.get("filialId")); }, []); return <p>Conteúdo da filial</p>; }
  const identity = { usuarioId: "usuario-1", perfil: "ADMINISTRADOR" as const, empresaId, filialId: null, filiaisAtivas: [{ id: filialId, nome: "Matriz" }] };
  const view = render(<EmpresaShell identity={identity}><Content /></EmpresaShell>);
  expect(loaded).not.toHaveBeenCalled();
  expect(screen.queryByText("Conteúdo da filial")).toBeNull();
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  finish(Response.json({ scope: "FILIAL", access: "READ_WRITE", usuarioId: "usuario-1", perfil: "ADMINISTRADOR", empresaId, filialId, state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" } }));
  await waitFor(() => expect(navigation.router.replace).toHaveBeenCalledWith(`/app/produtos?filialId=${filialId}`));
  expect(loaded).not.toHaveBeenCalled();
  navigation.searchParams = new URLSearchParams({ filialId });
  view.rerender(<EmpresaShell identity={identity}><Content /></EmpresaShell>);
  await waitFor(() => expect(loaded).toHaveBeenCalledExactlyOnceWith(filialId));
});

test("várias filiais mantêm acesso ao contexto consolidado sem seleção automática", () => {
  const request = vi.fn(); vi.stubGlobal("fetch", request);
  render(<EmpresaShell identity={{ usuarioId: "usuario-1", perfil: "ADMINISTRADOR", empresaId, filialId: null, filiaisAtivas: [{ id: filialId, nome: "Matriz" }, { id: "33333333-3333-4333-8333-333333333333", nome: "Norte" }] }}><p>Consolidado disponível</p></EmpresaShell>);
  expect(screen.getByText("Consolidado disponível")).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
});

test("seleção explícita de Todas as filiais permanece disponível com uma única filial", async () => {
  navigation.searchParams = new URLSearchParams(`filialId=${filialId}`);
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const identity = { usuarioId: "usuario-1", perfil: "ADMINISTRADOR" as const, empresaId, filialId: null, filiaisAtivas: [{ id: filialId, nome: "Matriz" }] };
  const user = userEvent.setup();
  const view = render(<EmpresaShell identity={identity}><p>Conteúdo consolidado</p></EmpresaShell>);
  await user.selectOptions(screen.getByRole("combobox", { name: "Contexto de filial" }), "");
  await waitFor(() => expect(navigation.router.replace).toHaveBeenCalledWith("/app/produtos?contextoFiliais=todas"));
  navigation.searchParams = new URLSearchParams("contextoFiliais=todas");
  view.rerender(<EmpresaShell identity={identity}><p>Conteúdo consolidado</p></EmpresaShell>);
  expect(screen.getByText("Conteúdo consolidado")).toBeTruthy();
  expect(screen.queryByText("Selecionando contexto de filial…")).toBeNull();
  expect((screen.getByRole("combobox", { name: "Contexto de filial" }) as HTMLSelectElement).value).toBe("");
  expect(request).not.toHaveBeenCalled();
  expect(navigation.router.replace).toHaveBeenCalledTimes(1);
});

test("falha de validação inicial não libera o conteúdo consolidado", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 503 })));
  render(<EmpresaShell identity={{ usuarioId: "usuario-1", perfil: "ADMINISTRADOR", empresaId, filialId: null, filiaisAtivas: [{ id: filialId, nome: "Matriz" }] }}><p>Conteúdo indevido</p></EmpresaShell>);
  await screen.findAllByText(/Não foi possível selecionar a filial automaticamente/);
  expect(screen.queryByText("Conteúdo indevido")).toBeNull();
});

test("resposta atrasada da seleção automática não desfaz navegação", async () => {
  let finish: ((response: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const context = {
    scope: "FILIAL",
    access: "READ_WRITE",
    usuarioId: "usuario-1",
    perfil: "ADMINISTRADOR",
    empresaId,
    filialId,
    state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" },
  };
  let calls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      ++calls === 1 ? pending : Response.json(context),
    ),
  );
  const identity = {
    usuarioId: "usuario-1",
    perfil: "ADMINISTRADOR" as const,
    empresaId,
    filialId: null,
    filiaisAtivas: [{ id: filialId, nome: "Matriz" }],
  };
  const { rerender } = render(<FilialContextControl identity={identity} />);
  await waitFor(() => expect(calls).toBe(1));
  navigation.pathname = "/app/usuarios";
  rerender(<FilialContextControl identity={identity} />);
  finish?.(Response.json(context));
  await waitFor(() =>
    expect(navigation.router.replace).toHaveBeenCalledWith(
      `/app/usuarios?filialId=${filialId}`,
    ),
  );
  expect(navigation.router.replace).not.toHaveBeenCalledWith(
    `/app/produtos?filialId=${filialId}`,
  );
});

test("seleciona automaticamente a única filial validada ao entrar sem contexto", async () => {
  navigation.searchParams = new URLSearchParams(
    "busca=Ana&pagina=3&usuarioId=anterior&usuarioFilialId=anterior",
  );
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({
      scope: "FILIAL",
      access: "READ_WRITE",
      usuarioId: "usuario-1",
      perfil: "ADMINISTRADOR",
      empresaId,
      filialId,
      state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" },
    }),
  );
  vi.stubGlobal("fetch", request);
  render(
    <FilialContextControl
      identity={{
        usuarioId: "usuario-1",
        perfil: "ADMINISTRADOR",
        empresaId,
        filialId: null,
        filiaisAtivas: [{ id: filialId, nome: "Matriz" }],
      }}
    />,
  );
  await waitFor(() =>
    expect(navigation.router.replace).toHaveBeenCalledWith(
      `/app/produtos?busca=Ana&filialId=${filialId}`,
    ),
  );
  expect(request).toHaveBeenCalledTimes(1);
});

afterEach(() => {
  cleanup();
  navigation.router.replace.mockReset();
  navigation.searchParams = new URLSearchParams();
  navigation.pathname = "/app/produtos";
  vi.unstubAllGlobals();
});

test("administrador valida a filial real antes de trocar o contexto na URL", async () => {
  const request = vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path.endsWith("/filiais")) {
      return Response.json([
        { id: filialId, nome: "Matriz" },
        { id: "33333333-3333-4333-8333-333333333333", nome: "Norte" },
      ]);
    }
    return Response.json({
      scope: "FILIAL",
      access: "READ_WRITE",
      usuarioId: "usuario-1",
      perfil: "ADMINISTRADOR",
      empresaId,
      filialId,
      state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" },
    });
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();

  render(
    <FilialContextControl
      identity={{
        usuarioId: "usuario-1",
        perfil: "ADMINISTRADOR",
        empresaId,
        filialId: null,
      }}
    />,
  );

  const select = await screen.findByRole("combobox", {
    name: "Contexto de filial",
  });
  expect(screen.getByRole("option", { name: "Todas as filiais" })).toBeTruthy();
  await user.selectOptions(select, filialId);

  await waitFor(() => {
    expect(navigation.router.replace).toHaveBeenCalledWith(
      `/app/produtos?filialId=${filialId}`,
    );
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("status")).toBeNull();
});

test.each([
  {
    destino: "33333333-3333-4333-8333-333333333333",
    descricao: "outra filial",
  },
  { destino: "", descricao: "Todas as filiais" },
])(
  "limpa filtros de produto e local ao selecionar $descricao",
  async ({ destino }) => {
    const outraFilialId = "33333333-3333-4333-8333-333333333333";
    navigation.pathname = "/app/locais";
    navigation.searchParams = new URLSearchParams(
      `filialId=${filialId}&busca=deposito&ativo=true&pagina=3&historicoPagina=4&localPagina=2&produtoId=44444444-4444-4444-8444-444444444444&localId=55555555-5555-4555-8555-555555555555`,
    );
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({
        scope: "FILIAL",
        access: "READ_WRITE",
        usuarioId: "usuario-1",
        perfil: "ADMINISTRADOR",
        empresaId,
        filialId: outraFilialId,
        state: { usuario: "ATIVA", empresa: "ATIVA", filial: "ATIVA" },
      }),
    );
    vi.stubGlobal("fetch", request);
    const user = userEvent.setup();
    render(
      <FilialContextControl
        identity={{
          usuarioId: "usuario-1",
          perfil: "ADMINISTRADOR",
          empresaId,
          filialId: null,
          filiaisAtivas: [
            { id: filialId, nome: "Matriz" },
            { id: outraFilialId, nome: "Norte" },
          ],
        }}
      />,
    );

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Contexto de filial" }),
      destino,
    );

    await waitFor(() =>
      expect(navigation.router.replace).toHaveBeenCalledWith(
        destino
          ? `/app/locais?filialId=${outraFilialId}&busca=deposito&ativo=true`
          : "/app/locais?busca=deposito&ativo=true&contextoFiliais=todas",
      ),
    );
    expect(request).toHaveBeenCalledTimes(destino ? 1 : 0);
    expect(screen.queryByRole("status")).toBeNull();
  },
);

test("limpa filtros vinculados ao remover uma filial indisponível da URL", async () => {
  navigation.pathname = "/app/locais";
  navigation.searchParams = new URLSearchParams(
    `filialId=${filialId}&busca=deposito&ativo=true&pagina=3&historicoPagina=4&localPagina=2&produtoId=44444444-4444-4444-8444-444444444444&localId=55555555-5555-4555-8555-555555555555`,
  );
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  render(
    <FilialContextControl
      identity={{
        usuarioId: "usuario-1",
        perfil: "ADMINISTRADOR",
        empresaId,
        filialId: null,
        filiaisAtivas: [],
      }}
    />,
  );

  await waitFor(() =>
    expect(navigation.router.replace).toHaveBeenCalledWith(
      "/app/locais?busca=deposito&ativo=true",
    ),
  );
  expect(request).not.toHaveBeenCalled();
});

test("operacional vê a filial vinculada sem controle de alternância", () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  render(
    <FilialContextControl
      identity={{
        usuarioId: "usuario-2",
        perfil: "OPERACIONAL",
        empresaId,
        filialId,
      }}
    />,
  );
  expect(screen.getByText("Filial vinculada")).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

test("mantém as opções da sessão ao navegar entre abas sem nova consulta ou loading", async () => {
  navigation.searchParams = new URLSearchParams(`filialId=${filialId}`);
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const identity = {
    usuarioId: "usuario-1",
    perfil: "ADMINISTRADOR" as const,
    empresaId,
    filialId: null,
    empresaNomeFantasia: "Loja Centro",
    filiaisAtivas: [{ id: filialId, nome: "Matriz" }],
  };
  const { rerender } = render(<FilialContextControl identity={identity} />);
  expect(
    (
      screen.getByRole("combobox", {
        name: "Contexto de filial",
      }) as HTMLSelectElement
    ).value,
  ).toBe(filialId);
  for (const pathname of ["/app/categorias", "/app/locais", "/app/dashboard"]) {
    navigation.pathname = pathname;
    rerender(<FilialContextControl identity={identity} />);
    expect(
      screen.queryByRole("option", { name: "Carregando filiais…" }),
    ).toBeNull();
    expect(
      (
        screen.getByRole("combobox", {
          name: "Contexto de filial",
        }) as HTMLSelectElement
      ).disabled,
    ).toBe(false);
  }
  expect(request).not.toHaveBeenCalled();
});

test("operacional mantém o contexto visível e remove filial manipulada da URL", async () => {
  navigation.searchParams = new URLSearchParams(
    "filialId=33333333-3333-4333-8333-333333333333&busca=telefone&pagina=2",
  );
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const identity = {
    usuarioId: "usuario-2",
    perfil: "OPERACIONAL" as const,
    empresaId,
    filialId,
  };
  const { rerender } = render(<FilialContextControl identity={identity} />);

  const context = screen.getByRole("group", { name: "Filial vinculada" });
  expect(context.className.split(" ")).not.toContain("hidden");
  expect(screen.getByText(filialId)).toBeTruthy();
  await waitFor(() => {
    expect(navigation.router.replace).toHaveBeenCalledWith(
      "/app/produtos?busca=telefone&pagina=2",
      { scroll: false },
    );
  });

  navigation.searchParams = new URLSearchParams("busca=telefone&pagina=2");
  rerender(<FilialContextControl identity={identity} />);
  expect(navigation.router.replace).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
});

test("sessão expirada ao listar filiais redireciona para o login", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () =>
      Response.json({ code: "SESSION_INVALID" }, { status: 401 }),
    ),
  );

  render(
    <FilialContextControl
      identity={{
        usuarioId: "usuario-1",
        perfil: "ADMINISTRADOR",
        empresaId,
        filialId: null,
      }}
    />,
  );

  await waitFor(() => {
    expect(navigation.router.replace).toHaveBeenCalledWith("/login");
  });
});

test("filial inativada entre listagem e seleção é recusada e recarrega opções", async () => {
  let listCalls = 0;
  const request = vi.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith("/filiais")) {
      listCalls += 1;
      return Response.json(
        listCalls === 1
          ? [
              { id: filialId, nome: "Matriz" },
              { id: "33333333-3333-4333-8333-333333333333", nome: "Norte" },
            ]
          : [],
      );
    }
    return Response.json({ code: "ACCESS_DENIED" }, { status: 403 });
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();

  render(
    <FilialContextControl
      identity={{
        usuarioId: "usuario-1",
        perfil: "ADMINISTRADOR",
        empresaId,
        filialId: null,
      }}
    />,
  );

  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Contexto de filial" }),
    filialId,
  );
  expect((await screen.findByRole("alert")).textContent).toContain(
    "A filial não está mais disponível para este acesso.",
  );
  await waitFor(() => expect(listCalls).toBe(2));
  expect(screen.queryByRole("status")).toBeNull();
  expect(navigation.router.replace).not.toHaveBeenCalledWith(
    `/app/produtos?filialId=${filialId}`,
  );
});

test("falha da listagem permite retry acionado por teclado", async () => {
  let calls = 0;
  const request = vi.fn<typeof fetch>(async () => {
    calls += 1;
    return calls === 1
      ? Response.json({ code: "SERVICE_UNAVAILABLE" }, { status: 503 })
      : Response.json([
          { id: filialId, nome: "Matriz" },
          { id: "33333333-3333-4333-8333-333333333333", nome: "Norte" },
        ]);
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();

  render(
    <FilialContextControl
      identity={{
        usuarioId: "usuario-1",
        perfil: "ADMINISTRADOR",
        empresaId,
        filialId: null,
      }}
    />,
  );

  const retry = await screen.findByRole("button", {
    name: "Tentar carregar filiais novamente",
  });
  await user.tab();
  expect(document.activeElement).toBe(retry);
  await user.keyboard("{Enter}");
  expect(
    await screen.findByRole("combobox", { name: "Contexto de filial" }),
  ).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(2);
});

function render(ui: ReactElement) {
  return renderView(ui, { wrapper: ToastProvider });
}
