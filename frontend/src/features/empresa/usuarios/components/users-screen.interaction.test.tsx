import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { UsersScreen } from "./users-screen";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const destinoId = "44444444-4444-4444-8444-444444444444";
const usuario = {
  id: "33333333-3333-4333-8333-333333333333",
  nome: "Ana Oliveira",
  email: "ana@example.com",
  empresaId,
  filialId,
  estado: "PENDENTE_ATIVACAO",
  habilitada: false,
};
const filiais = [
  { id: filialId, nome: "Centro" },
  { id: destinoId, nome: "Shopping" },
];
const query = { busca: "", estado: "" as const, pagina: 1, limite: 20 };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.replace.mockReset();
  window.history.replaceState(null, "", "/app/usuarios");
});

test("admin cadastra pelo teclado sem solicitar convite implicitamente", async () => {
  const request = vi.fn<typeof fetch>(async (input, init) => {
    if (String(input).endsWith("/filiais")) return Response.json(filiais);
    if (init?.method === "POST") return Response.json(usuario, { status: 201 });
    return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(
    <ToastProvider>
      <UsersScreen
        empresaId={empresaId}
        filialIdAtiva={filialId}
        initialQuery={query}
        perfil="ADMINISTRADOR"
      />
    </ToastProvider>,
  );
  await screen.findByText("Nenhum usuário cadastrado");
  const create = screen.getByRole("button", { name: "Novo usuário" });
  create.focus();
  await user.keyboard("{Enter}");
  const dialog = screen.getByRole("dialog", { name: "Novo usuário" });
  await user.type(
    within(dialog).getByRole("textbox", { name: "Nome *" }),
    usuario.nome,
  );
  await user.type(
    within(dialog).getByRole("textbox", { name: "E-mail *" }),
    usuario.email,
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Cadastrar usuário" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Usuário cadastrado" }),
  ).toBeTruthy();
  expect(
    request.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(1);
  expect(
    request.mock.calls.some(([url]) => String(url).endsWith("/convite")),
  ).toBe(false);
});

function renderUsers(
  filial: string | null = filialId,
  perfil: "ADMINISTRADOR" | "OPERACIONAL" = "ADMINISTRADOR",
  todasFiliais = false,
) {
  return render(
    <ToastProvider>
      <UsersScreen
        empresaId={empresaId}
        filialIdAtiva={filial}
        todasFiliais={todasFiliais}
        initialQuery={query}
        perfil={perfil}
      />
    </ToastProvider>,
  );
}
function mockList(
  override?: (
    url: string,
    init?: RequestInit,
  ) => Response | Promise<Response> | undefined,
) {
  const request = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    const result = override?.(url, init);
    if (result) return result;
    if (url.endsWith("/filiais")) return Response.json(filiais);
    if (url.endsWith(`/usuarios/${usuario.id}`)) return Response.json(usuario);
    return Response.json({ itens: [usuario], total: 1, pagina: 1, limite: 20 });
  });
  vi.stubGlobal("fetch", request);
  return request;
}
test("operacional não acessa administração nem dispara consultas", () => {
  const request = mockList();
  renderUsers(filialId, "OPERACIONAL");
  expect(screen.getByRole("heading", { name: "Acesso negado" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Novo usuário" })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
test("consulta histórico na aba, mostra motivo, responsável e horário e permite repetir falha", async () => {
  let failHistory = true;
  const request = mockList((url) => {
    if (!url.includes("/historico-bloqueios")) return;
    if (failHistory) return Response.json({}, { status: 503 });
    return Response.json({
      empresaId,
      filialId,
      usuarioId: usuario.id,
      pagina: 1,
      limite: 20,
      total: 2,
      itens: [
        {
          id: "55555555-5555-4555-8555-555555555555",
          acao: "DESBLOQUEAR_CONTA",
          motivo: "Acesso liberado após revisão",
          responsavel: "Maria Souza",
          ocorridoEm: "2026-11-08T10:20:30.000Z",
        },
        {
          id: "66666666-6666-4666-8666-666666666666",
          acao: "BLOQUEAR_CONTA",
          motivo: "Acesso suspenso para revisão",
          responsavel: "Pedro Lima",
          ocorridoEm: "2026-11-07T10:20:30.000Z",
        },
      ],
    });
  });
  const user = userEvent.setup();
  renderUsers();
  await user.click(
    await screen.findByRole("link", { name: "Consultar usuário Ana Oliveira" }),
  );
  await screen.findByRole("heading", { name: "Ana Oliveira" });
  expect(
    request.mock.calls.some(([url]) =>
      String(url).includes("historico-bloqueios"),
    ),
  ).toBe(false);
  await user.click(screen.getByRole("tab", { name: "Histórico de bloqueios" }));
  await screen.findByRole("heading", {
    name: "Não foi possível carregar o histórico",
  });
  failHistory = false;
  await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
  await screen.findByText("Acesso liberado após revisão");
  expect(screen.getByText("Maria Souza")).toBeTruthy();
  expect(screen.getByText("Pedro Lima")).toBeTruthy();
  expect(screen.getByText("Acesso suspenso para revisão")).toBeTruthy();
  expect(screen.getByText(/08\/11\/2026/)).toBeTruthy();
  expect(screen.getAllByRole("time")).toHaveLength(2);
  expect(screen.queryByText(/A transferência altera o vínculo/)).toBeNull();
  expect(
    screen.queryByText(/O administrador da empresa gerencia o bloqueio/),
  ).toBeNull();
});
test("admin confirma bloqueio com justificativa e pode desbloquear pela listagem", async () => {
  let estado = "ATIVA";
  const request = mockList((url, init) => {
    if (url.endsWith("/bloquear") || url.endsWith("/desbloquear")) {
      expect(JSON.parse(String(init?.body))).toEqual({
        justificativa: "Acesso revisado",
      });
      estado = url.endsWith("/bloquear") ? "BLOQUEADA" : "ATIVA";
      return Response.json({ ...usuario, estado, habilitada: true });
    }
    if (url.includes("usuarios?"))
      return Response.json({
        itens: [{ ...usuario, estado, habilitada: true }],
        total: 1,
        pagina: 1,
        limite: 20,
      });
  });
  const user = userEvent.setup();
  renderUsers();
  for (const acao of ["Bloquear", "Desbloquear"]) {
    await user.click(await screen.findByRole("button", { name: "Mais ações para Ana Oliveira" }));
    await user.click(
      screen.getByRole("menuitem", {
        name: `${acao} usuário Ana Oliveira`,
      }),
    );
    const dialog = screen.getByRole("dialog", { name: `${acao} usuário` });
    const confirm = within(dialog).getByRole<HTMLButtonElement>("button", {
      name: `Confirmar ${acao.toLowerCase() === "bloquear" ? "bloqueio" : "desbloqueio"}`,
    });
    expect(confirm.disabled).toBe(true);
    await user.type(
      within(dialog).getByRole("textbox", { name: "Justificativa *" }),
      "Acesso revisado",
    );
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
  expect(
    request.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(2);
});
test("listagem permite solicitar convite pendente após confirmação", async () => {
  const request = mockList((url) =>
    url.endsWith("/convite")
      ? Response.json({ estado: "SOLICITADO" }, { status: 202 })
      : undefined,
  );
  const user = userEvent.setup();
  renderUsers();
  await user.click(await screen.findByRole("button", { name: "Mais ações para Ana Oliveira" }));
  await user.click(
    screen.getByRole("menuitem", {
      name: "Solicitar convite para Ana Oliveira",
    }),
  );
  const dialog = screen.getByRole("dialog", { name: "Solicitar convite" });
  expect(
    request.mock.calls.some(([url]) => String(url).endsWith("/convite")),
  ).toBe(false);
  await user.click(
    within(dialog).getByRole("button", { name: "Solicitar convite" }),
  );
  await screen.findByText("Convite solicitado");
  expect(
    request.mock.calls.filter(([url]) => String(url).endsWith("/convite")),
  ).toHaveLength(1);
});

test("listagem não oferece convite para conta ativa ou consulta consolidada", async () => {
  mockList((url) =>
    url.includes("usuarios?")
      ? Response.json({
          itens: [{ ...usuario, estado: "ATIVA", habilitada: true }],
          total: 1,
          pagina: 1,
          limite: 20,
        })
      : undefined,
  );
  renderUsers();
  await screen.findByRole("link", { name: "Consultar usuário Ana Oliveira" });
  expect(
    screen.queryByRole("button", { name: /Solicitar convite/ }),
  ).toBeNull();
  cleanup();
  mockList();
  renderUsers(null);
  await screen.findByRole("link", { name: "Consultar usuário Ana Oliveira" });
  expect(
    screen.queryByRole("button", { name: /Solicitar convite/ }),
  ).toBeNull();
});
test("consolidado consulta sem permitir cadastro, edição ou transferência", async () => {
  const request = mockList();
  const user = userEvent.setup();
  renderUsers(null, "ADMINISTRADOR", true);
  await user.click(
    await screen.findByRole("link", {
      name: "Consultar usuário Ana Oliveira",
    }),
  );
  await screen.findByRole("heading", { name: "Ana Oliveira" });
  expect(new URLSearchParams(window.location.search).get("contextoFiliais")).toBe("todas");
  expect(
    request.mock.calls.some(([url]) =>
      String(url).includes(`/empresas/${empresaId}/usuarios?`),
    ),
  ).toBe(true);
  for (const name of [
    "Novo usuário",
    "Editar dados",
    "Transferir de filial",
    "Bloquear",
    "Desbloquear",
  ])
    expect(screen.queryByRole("button", { name })).toBeNull();
});
test("transferência confirma o efeito nas sessões e só permite outra tentativa após atualizar em caso de conflito", async () => {
  let attempts = 0;
  const request = mockList((url, init) => {
    if (url.endsWith("/transferencia")) {
      attempts++;
      expect(JSON.parse(String(init?.body))).toEqual({
        filialDestinoId: destinoId,
      });
      return attempts === 1
        ? Response.json({}, { status: 409 })
        : Response.json({ ...usuario, filialId: destinoId });
    }
  });
  const user = userEvent.setup();
  renderUsers();
  await user.click(
    await screen.findByRole("link", {
      name: "Consultar usuário Ana Oliveira",
    }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Transferir de filial" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Transferir de filial" });
  expect(
    within(dialog).getByText(
      /todas as sessões atuais deste usuário serão encerradas/,
    ),
  ).toBeTruthy();
  await user.selectOptions(
    within(dialog).getByRole("combobox", { name: "Filial de destino *" }),
    destinoId,
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Confirmar transferência" }),
  );
  await within(dialog).findByRole("alert");
  expect(
    within(dialog).getByRole<HTMLButtonElement>("button", {
      name: "Confirmar transferência",
    }).disabled,
  ).toBe(true);
  expect(within(dialog).getByRole<HTMLSelectElement>("combobox").value).toBe(
    destinoId,
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Atualizar dados" }),
  );
  await waitFor(() =>
    expect(
      within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Confirmar transferência",
      }).disabled,
    ).toBe(false),
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Confirmar transferência" }),
  );
  expect(await screen.findByText("Transferência concluída")).toBeTruthy();
  expect(
    request.mock.calls.filter(([url]) =>
      String(url).endsWith("/transferencia"),
    ),
  ).toHaveLength(2);
});
test("erro recuperável preserva valores, impede duplo envio e valida campos com foco", async () => {
  let resolveSave: ((r: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    resolveSave = resolve;
  });
  const request = mockList((_url, init) =>
    init?.method === "POST" ? pending : undefined,
  );
  const user = userEvent.setup();
  renderUsers();
  await user.click(await screen.findByRole("button", { name: "Novo usuário" }));
  const dialog = screen.getByRole("dialog", { name: "Novo usuário" });
  const name = within(dialog).getByRole("textbox", { name: "Nome *" });
  await user.click(
    within(dialog).getByRole("button", { name: "Cadastrar usuário" }),
  );
  expect(document.activeElement).toBe(name);
  expect(name.getAttribute("aria-invalid")).toBe("true");
  await user.type(name, "Bruno");
  await user.type(
    within(dialog).getByRole("textbox", { name: "E-mail *" }),
    "bruno@example.com",
  );
  const form = name.closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(
    request.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(1);
  resolveSave?.(Response.json({}, { status: 409 }));
  await within(dialog).findByRole("alert");
  expect((name as HTMLInputElement).value).toBe("Bruno");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Novo usuário" }),
  );
});
test("pesquisa e filtro vão à API e são preservados na volta da consulta", async () => {
  const request = mockList();
  const user = userEvent.setup();
  renderUsers();
  await screen.findByRole("link", { name: "Consultar usuário Ana Oliveira" });
  await user.type(
    screen.getByRole("textbox", { name: "Pesquisar por nome ou e-mail" }),
    "Ana{Enter}",
  );
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Situação" }),
    "BLOQUEADA",
  );
  await user.click(
    await screen.findByRole("link", {
      name: "Consultar usuário Ana Oliveira",
    }),
  );
  await screen.findByRole("heading", { name: "Ana Oliveira" });
  await user.click(
    screen.getByRole("link", { name: "← Voltar para usuários" }),
  );
  expect(
    screen.getByRole<HTMLInputElement>("textbox", {
      name: "Pesquisar por nome ou e-mail",
    }).value,
  ).toBe("Ana");
  expect(
    screen.getByRole<HTMLSelectElement>("combobox", { name: "Situação" }).value,
  ).toBe("BLOQUEADA");
  expect(window.location.search).toContain("estado=BLOQUEADA");
  expect(
    request.mock.calls.some(([url]) =>
      String(url).includes("busca=Ana&estado=BLOQUEADA"),
    ),
  ).toBe(true);
});
test("sessão expirada redireciona ao login e falha de consulta permite nova tentativa", async () => {
  let fail = true;
  mockList((url) =>
    url.includes("usuarios?") && fail
      ? Response.json({}, { status: 503 })
      : undefined,
  );
  const user = userEvent.setup();
  renderUsers();
  await screen.findByRole("heading", {
    name: "Não foi possível carregar os usuários",
  });
  fail = false;
  await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
  await screen.findByRole("link", { name: "Consultar usuário Ana Oliveira" });
  cleanup();
  mockList(() => Response.json({}, { status: 401 }));
  renderUsers();
  await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/login"));
});

test("voltar pelo histórico não exibe ações do detalhe anterior durante a consulta", async () => {
  const bruno = {
    ...usuario,
    id: "55555555-5555-4555-8555-555555555555",
    nome: "Bruno",
  };
  let delayAna = false;
  let finish: ((r: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  mockList((url) => {
    if (url.endsWith(`/usuarios/${usuario.id}`) && delayAna) return pending;
    if (url.endsWith(`/usuarios/${bruno.id}`)) return Response.json(bruno);
    if (url.includes("usuarios?"))
      return Response.json({
        itens: [usuario, bruno],
        total: 2,
        pagina: 1,
        limite: 20,
      });
  });
  const user = userEvent.setup();
  renderUsers();
  await user.click(
    await screen.findByRole("link", { name: "Consultar usuário Ana Oliveira" }),
  );
  await screen.findByRole("heading", { name: "Ana Oliveira" });
  await user.click(
    screen.getByRole("link", { name: "← Voltar para usuários" }),
  );
  await user.click(
    screen.getByRole("link", { name: "Consultar usuário Bruno" }),
  );
  await screen.findByRole("heading", { name: "Bruno" });
  delayAna = true;
  window.history.replaceState(
    null,
    "",
    `/app/usuarios?filialId=${filialId}&usuarioId=${usuario.id}&usuarioFilialId=${filialId}`,
  );
  fireEvent.popState(window);
  expect(screen.queryByRole("heading", { name: "Bruno" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Editar dados" })).toBeNull();
  finish?.(Response.json(usuario));
  await screen.findByRole("heading", { name: "Ana Oliveira" });
});

test("transferência do único item da última página retorna à última página válida sem perder filtros", async () => {
  let transferred = false;
  const request = mockList((url) => {
    if (url.endsWith("/transferencia")) {
      transferred = true;
      return Response.json({ ...usuario, filialId: destinoId });
    }
    if (url.includes("usuarios?")) {
      const pagina = Number(
        new URL(url, "http://localhost").searchParams.get("pagina"),
      );
      return Response.json({
        itens: transferred && pagina === 2 ? [] : [usuario],
        total: transferred ? 20 : 21,
        pagina,
        limite: 20,
      });
    }
  });
  const user = userEvent.setup();
  render(
    <ToastProvider>
      <UsersScreen
        empresaId={empresaId}
        filialIdAtiva={filialId}
        perfil="ADMINISTRADOR"
        initialQuery={{ ...query, busca: "Ana", pagina: 2 }}
      />
    </ToastProvider>,
  );
  await user.click(
    await screen.findByRole("link", { name: "Consultar usuário Ana Oliveira" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Transferir de filial" }),
  );
  const dialog = screen.getByRole("dialog");
  await user.selectOptions(within(dialog).getByRole("combobox"), destinoId);
  await user.click(
    within(dialog).getByRole("button", { name: "Confirmar transferência" }),
  );
  await waitFor(() =>
    expect(
      request.mock.calls.some(([url]) =>
        String(url).includes("pagina=1&limite=20&busca=Ana"),
      ),
    ).toBe(true),
  );
  expect(screen.queryByText("Nenhum resultado encontrado")).toBeNull();
  expect(window.location.search).toContain("pagina=1");
  expect(window.location.search).toContain("busca=Ana");
});
