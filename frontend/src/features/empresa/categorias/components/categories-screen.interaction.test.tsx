import type { ReactElement } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { cleanup, fireEvent, render as renderView, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { CategoriasQuery } from "../model/categoria";
import { CategoriesScreen } from "./categories-screen";

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
}));

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const categoriaId = "33333333-3333-4333-8333-333333333333";
const novaCategoriaId = "44444444-4444-4444-8444-444444444444";
const timestamp = "2026-10-23T20:00:00.000Z";
const initialQuery: CategoriasQuery = {
  busca: "",
  pagina: 1,
  limite: 20,
};
const categoria = {
  id: categoriaId,
  empresaId,
  nome: "Celulares",
  createdAt: timestamp,
  updatedAt: timestamp,
};

function page(itens = [categoria]) {
  return { itens, total: itens.length, pagina: 1, limite: 20 };
}

afterEach(() => {
  cleanup();
  navigation.replace.mockReset();
  window.history.replaceState(null, "", "/app/categorias");
  vi.unstubAllGlobals();
});

test("busca de categorias preserva a escolha de Todas as filiais", async () => {
  window.history.replaceState(null, "", "/app/categorias?contextoFiliais=todas");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(page())));
  const user = userEvent.setup();
  render(<CategoriesScreen empresaId={empresaId} perfil="ADMINISTRADOR" filialIdAtiva={null} initialQuery={initialQuery} />);
  await user.type(screen.getByPlaceholderText("Buscar por nome"), "Celulares");
  await user.click(screen.getByRole("button", { name: "Buscar" }));
  const params = new URLSearchParams(window.location.search);
  expect(params.get("busca")).toBe("Celulares");
  expect(params.get("contextoFiliais")).toBe("todas");
});

test("administrador lista, cria e edita categorias pelo teclado", async () => {
  let itens = [categoria];
  const request = vi.fn<typeof fetch>(async (_input, init) => {
    if (init?.method === "POST") {
      const nome = JSON.parse(String(init.body)).nome;
      const created = { ...categoria, id: novaCategoriaId, nome };
      itens = [...itens, created];
      return Response.json(created, { status: 201 });
    }
    if (init?.method === "PATCH") {
      const nome = JSON.parse(String(init.body)).nome;
      const updated = { ...categoria, nome };
      itens = itens.map((item) => item.id === categoriaId ? updated : item);
      return Response.json(updated);
    }
    return Response.json(page(itens));
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(
    <CategoriesScreen
      empresaId={empresaId}
      filialIdAtiva={filialId}
      initialQuery={initialQuery}
      perfil="ADMINISTRADOR"
    />,
  );

  expect(await screen.findByText("Celulares")).toBeTruthy();
  expect(request.mock.calls.some(([input]) =>
    String(input).includes(`/empresas/${empresaId}/categorias?`))).toBe(true);

  const create = screen.getByRole("button", { name: "Nova categoria" });
  create.focus();
  await user.keyboard("{Enter}");
  const name = screen.getByRole("textbox", { name: "Nome" });
  await user.type(name, "Capas");
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Categoria “Capas” criada com sucesso.")).toBeTruthy();
  expect(screen.getAllByText("Categoria “Capas” criada com sucesso.")).toHaveLength(1);
  expect(screen.getByText("Categoria “Capas” criada com sucesso.").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(await screen.findByText("Capas")).toBeTruthy();

  const edit = screen.getByRole("button", { name: "Editar categoria Celulares" });
  edit.focus();
  await user.keyboard("{Enter}");
  const editName = screen.getByRole("textbox", { name: "Nome" });
  await user.clear(editName);
  await user.type(editName, "Smartphones");
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
  expect(await screen.findByText("Categoria “Smartphones” atualizada com sucesso.")).toBeTruthy();
  expect(await screen.findByText("Smartphones")).toBeTruthy();
  expect(request.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  expect(request.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);
});

test("operacional consulta pela filial vinculada sem ações de escrita", async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json(page()));
  vi.stubGlobal("fetch", request);
  render(
    <CategoriesScreen
      empresaId={empresaId}
      filialIdAtiva={filialId}
      initialQuery={initialQuery}
      perfil="OPERACIONAL"
    />,
  );
  expect(await screen.findByText("Celulares")).toBeTruthy();
  expect(request.mock.calls.some(([input]) =>
    String(input).includes(`/filiais/${filialId}/categorias?`))).toBe(true);
  expect(screen.queryByRole("button", { name: "Nova categoria" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Editar categoria/ })).toBeNull();
});

test("impede duplo envio e preserva o formulário após falha recuperável", async () => {
  let resolveMutation: ((response: Response) => void) | undefined;
  const pendingMutation = new Promise<Response>((resolve) => {
    resolveMutation = resolve;
  });
  const request = vi.fn<typeof fetch>(async (_input, init) => {
    if (init?.method === "POST") return pendingMutation;
    return Response.json(page());
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(
    <CategoriesScreen
      empresaId={empresaId}
      filialIdAtiva={filialId}
      initialQuery={initialQuery}
      perfil="ADMINISTRADOR"
    />,
  );
  await screen.findByText("Celulares");
  await user.click(screen.getByRole("button", { name: "Nova categoria" }));
  const input = screen.getByRole("textbox", { name: "Nome" });
  await user.type(input, "Teclados");
  const form = input.closest("form");
  expect(form).not.toBeNull();
  fireEvent.submit(form!);
  fireEvent.submit(form!);
  expect(request.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  resolveMutation?.(Response.json({}, { status: 503 }));
  expect((await screen.findByRole("alert")).textContent).toBe("Não foi possível salvar a categoria. Tente novamente.");
  expect((screen.getByRole("textbox", { name: "Nome" }) as HTMLInputElement).value)
    .toBe("Teclados");
  expect(screen.getByRole("button", { name: "Criar categoria" }).hasAttribute("disabled"))
    .toBe(false);
});

test("exibe loading, permite retry e diferencia lista vazia", async () => {
  let calls = 0;
  const request = vi.fn<typeof fetch>(async () => {
    calls += 1;
    return calls === 1
      ? Response.json({}, { status: 503 })
      : Response.json(page([]));
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(
    <CategoriesScreen
      empresaId={empresaId}
      filialIdAtiva={filialId}
      initialQuery={initialQuery}
      perfil="OPERACIONAL"
    />,
  );
  expect(screen.getByText("Carregando categorias…")).toBeTruthy();
  expect(await screen.findByText("Não foi possível carregar as categorias")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(await screen.findByText("Nenhuma categoria cadastrada")).toBeTruthy();
});

test("sessão expirada redireciona e 403 apresenta acesso negado", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () =>
    Response.json({}, { status: 401 })));
  const { unmount } = render(
    <CategoriesScreen
      empresaId={empresaId}
      filialIdAtiva={filialId}
      initialQuery={initialQuery}
      perfil="OPERACIONAL"
    />,
  );
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith("/login"));
  unmount();
  navigation.replace.mockReset();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () =>
    Response.json({}, { status: 403 })));
  render(
    <CategoriesScreen
      empresaId={empresaId}
      filialIdAtiva={filialId}
      initialQuery={initialQuery}
      perfil="OPERACIONAL"
    />,
  );
  expect(await screen.findByText("Acesso negado")).toBeTruthy();
  expect(navigation.replace).not.toHaveBeenCalled();
});

function render(ui: ReactElement) {
  return renderView(ui, { wrapper: ToastProvider });
}
