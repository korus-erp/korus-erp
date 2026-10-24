import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { ProdutosQuery } from "../model/produto";
import { ProductsScreen } from "./products-screen";

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace }),
}));

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const categoriaId = "33333333-3333-4333-8333-333333333333";
const timestamp = "2026-10-23T20:00:00.000Z";

const initialQuery: ProdutosQuery = {
  filialId,
  busca: "",
  categoriaId: "",
  condicao: "",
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

const produto = {
  id: "44444444-4444-4444-8444-444444444444",
  empresaId,
  filialId,
  categoriaId,
  nome: "Telefone X",
  marca: "Korus",
  modelo: "Pro",
  cor: null,
  armazenamento: null,
  condicao: "NOVO",
  bateria: null,
  garantia: null,
  codigoBarras: null,
  precoCusto: null,
  precoVenda: "1999.90",
  excluidoEm: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

afterEach(() => {
  cleanup();
  navigation.replace.mockReset();
  window.history.replaceState(null, "", "/app/produtos");
  vi.unstubAllGlobals();
});

test("aplica filtros combinados e paginação preservando a filial autorizada", async () => {
  const request = vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path.includes("/categorias?")) {
      return Response.json({
        itens: [categoria],
        total: 1,
        pagina: 1,
        limite: 100,
      });
    }
    const pagina = Number(new URL(path, "http://korus.local").searchParams.get("pagina") ?? "1");
    return Response.json({
      itens: [produto],
      total: 45,
      pagina,
      limite: 20,
    });
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(<ProductsScreen
    empresaId={empresaId}
    filialIdVinculada={null}
    initialQuery={initialQuery}
    perfil="ADMINISTRADOR"
  />);

  expect(await screen.findByText("Telefone X")).toBeTruthy();
  expect(screen.getAllByText("Celulares")).toHaveLength(2);
  expect(screen.getByText("R$ 1.999,90")).toBeTruthy();

  const searchbox = screen.getByRole("searchbox", { name: "Produto" });
  await user.type(searchbox, "telefone");
  await user.selectOptions(screen.getByRole("combobox", { name: "Categoria" }), categoriaId);
  await user.selectOptions(screen.getByRole("combobox", { name: "Condição" }), "NOVO");
  searchbox.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => {
    expect(request.mock.calls.some(([input]) => {
      const path = String(input);
      return path.includes(`/filiais/${filialId}/produtos?`) &&
        path.includes("busca=telefone") && path.includes(`categoriaId=${categoriaId}`) &&
        path.includes("condicao=NOVO") && path.includes("pagina=1");
    })).toBe(true);
  });

  const nextPage = screen.getByRole("button", { name: "Ir para a página 2" });
  nextPage.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => {
    expect(request.mock.calls.some(([input]) =>
      String(input).includes("pagina=2"))).toBe(true);
  });
});

test("contexto todas as filiais não fabrica agregação nem dispara consulta", () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  render(<ProductsScreen
    empresaId={empresaId}
    filialIdVinculada={null}
    initialQuery={{ ...initialQuery, filialId: "" }}
    perfil="ADMINISTRADOR"
  />);
  expect(screen.getByText("Selecione uma filial para consultar produtos")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Buscar" })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

test("sessão expirada durante consulta redireciona para o login", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () =>
    Response.json({ code: "SESSION_INVALID" }, { status: 401 })));

  render(<ProductsScreen
    empresaId={empresaId}
    filialIdVinculada={null}
    initialQuery={initialQuery}
    perfil="ADMINISTRADOR"
  />);

  await waitFor(() => {
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });
});

test("filial não autorizada apresenta 403 sem renderizar catálogo", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () =>
    Response.json({ code: "ACCESS_DENIED" }, { status: 403 })));

  render(<ProductsScreen
    empresaId={empresaId}
    filialIdVinculada={null}
    initialQuery={initialQuery}
    perfil="ADMINISTRADOR"
  />);

  expect(await screen.findByText("Acesso negado")).toBeTruthy();
  expect(screen.queryByText("Telefone X")).toBeNull();
  expect(navigation.replace).not.toHaveBeenCalled();
});

test("voltar e avançar restaura filtros e página pelo histórico", async () => {
  const request = vi.fn<typeof fetch>(async (input) => {
    const path = String(input);
    if (path.includes("/categorias?")) {
      return Response.json({ itens: [categoria], total: 1, pagina: 1, limite: 100 });
    }
    const pagina = Number(new URL(path, "http://korus.local").searchParams.get("pagina") ?? "1");
    return Response.json({ itens: [produto], total: 45, pagina, limite: 20 });
  });
  vi.stubGlobal("fetch", request);

  render(<ProductsScreen
    empresaId={empresaId}
    filialIdVinculada={null}
    initialQuery={initialQuery}
    perfil="ADMINISTRADOR"
  />);
  expect(await screen.findByText("Telefone X")).toBeTruthy();

  window.history.pushState(null, "", `?filialId=${filialId}&busca=volta&pagina=2&limite=20`);
  window.history.pushState(null, "", `?filialId=${filialId}&busca=avanca&pagina=3&limite=20`);
  const back = new Promise<void>((resolve) => {
    window.addEventListener("popstate", () => resolve(), { once: true });
  });
  window.history.back();
  await back;
  await waitFor(() => {
    expect((screen.getByRole("searchbox", { name: "Produto" }) as HTMLInputElement).value)
      .toBe("volta");
    expect(request.mock.calls.some(([input]) => {
      const path = String(input);
      return path.includes("busca=volta") && path.includes("pagina=2");
    })).toBe(true);
  });

  const forward = new Promise<void>((resolve) => {
    window.addEventListener("popstate", () => resolve(), { once: true });
  });
  window.history.forward();
  await forward;
  await waitFor(() => {
    expect((screen.getByRole("searchbox", { name: "Produto" }) as HTMLInputElement).value)
      .toBe("avanca");
    expect(request.mock.calls.some(([input]) => {
      const path = String(input);
      return path.includes("busca=avanca") && path.includes("pagina=3");
    })).toBe(true);
  });
});
