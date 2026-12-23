import type { ReactElement } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { cleanup, render as renderView, screen, waitFor, within } from "@testing-library/react";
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
  controleEstoque: "UNIDADES",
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

function catalogoWithWrites(write: (url: string, init: RequestInit) => Promise<Response>) {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (init?.method !== "GET") return write(url, init ?? {});
    if (url.includes("/categorias?")) return Response.json({ itens: [categoria], total: 1, pagina: 1, limite: 100 });
    if (url.includes("/unidades-fisicas?")) return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
    return Response.json({ itens: [produto], total: 1, pagina: 1, limite: 20 });
  });
}

test("operacional cadastra produto com atributos opcionais, preserva formulário no erro e impede envio duplicado", async () => {
  let writes = 0;
  let finish: ((response: Response) => void) | undefined;
  const request = catalogoWithWrites(async (_url, init) => {
    writes++;
    if (writes === 1) return Response.json({ internal: "não exibir" }, { status: 400 });
    expect(JSON.parse(String(init.body))).toMatchObject({ nome: "Novo telefone", controleEstoque: "UNIDADES", precoVenda: "1234.56", precoCusto: null, marca: "Marca X", codigoBarras: "000123" });
    return new Promise<Response>((resolve) => { finish = resolve; });
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(<ProductsScreen empresaId={empresaId} filialIdVinculada={filialId} initialQuery={initialQuery} perfil="OPERACIONAL" />);
  const trigger = await screen.findByRole("button", { name: "Novo produto" });
  trigger.focus(); await user.keyboard("{Enter}");
  const dialog = within(screen.getByRole("dialog"));
  await user.type(dialog.getByLabelText("Nome *"), "Novo telefone");
  await user.selectOptions(dialog.getByLabelText("Categoria *"), categoriaId);
  await user.type(dialog.getByLabelText("Preço de venda (R$) *"), "1234,56");
  await user.selectOptions(dialog.getByLabelText("Controle de estoque *"), "UNIDADES");
  await user.type(dialog.getByLabelText("Marca"), "Marca X");
  await user.type(dialog.getByLabelText("Código de barras"), "000123");
  await user.click(dialog.getByRole("button", { name: "Salvar produto" }));
  expect(await dialog.findByRole("alert")).toHaveProperty("textContent", "Confira os campos informados e tente novamente.");
  expect((dialog.getByLabelText("Nome *") as HTMLInputElement).value).toBe("Novo telefone");
  expect(screen.queryByText("não exibir")).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Salvar produto" }));
  const busy = dialog.getByRole("button", { name: "Salvando…" });
  expect((busy as HTMLButtonElement).disabled).toBe(true);
  await user.click(busy);
  expect(writes).toBe(2);
  finish!(Response.json({ ...produto, nome: "Novo telefone", precoVenda: "1234.56" }, { status: 201 }));
  expect(await screen.findByText("Produto “Novo telefone” salvo com sucesso.")).toBeTruthy();
  expect(screen.getAllByText("Produto “Novo telefone” salvo com sucesso.")).toHaveLength(1);
  expect(screen.getByText("Produto “Novo telefone” salvo com sucesso.").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test("exclusão lógica exige confirmação, preserva produto no conflito e evita envio duplicado", async () => {
  let writes = 0;
  let deleted = false;
  let finish: ((response: Response) => void) | undefined;
  const request = catalogoWithWrites(async (_url, init) => {
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    writes++;
    if (writes === 1) return Response.json({ secret: "estoque de outro tenant" }, { status: 409 });
    return new Promise<Response>((resolve) => { finish = resolve; });
  });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
    if (deleted && init?.method === "GET" && String(url).includes("/produtos?")) return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
    return request(url, init);
  }));
  const user = userEvent.setup();
  render(<ProductsScreen empresaId={empresaId} filialIdVinculada={filialId} initialQuery={initialQuery} perfil="OPERACIONAL" />);
  const trigger = await screen.findByRole("button", { name: "Mais ações para Telefone X" });
  trigger.focus(); await user.keyboard("{Enter}{End}{Enter}");
  let dialog = within(screen.getByRole("dialog"));
  expect(writes).toBe(0);
  await user.click(dialog.getByRole("button", { name: "Confirmar exclusão" }));
  expect(await dialog.findByRole("alert")).toHaveProperty("textContent", "Não foi possível excluir. O produto pode ter estoque ou unidades pendentes. Atualize a consulta antes de tentar novamente.");
  expect(screen.queryByText("estoque de outro tenant")).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Cancelar" }));
  expect(document.activeElement).toBe(trigger);
  await user.click(trigger);
  await user.click(screen.getByRole("menuitem", { name: "Excluir Telefone X" }));
  dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: "Confirmar exclusão" }));
  await user.click(dialog.getByRole("button", { name: "Excluindo…" }));
  expect(writes).toBe(2);
  deleted = true;
  finish!(Response.json({ id: produto.id, excluidoEm: timestamp }));
  expect(await screen.findByText("Produto “Telefone X” excluído com sucesso.")).toBeTruthy();
  expect(await screen.findByText("Nenhum produto cadastrado nesta filial")).toBeTruthy();
});

test("administrador edita produto e limpa atributo opcional enviando null", async () => {
  const request = catalogoWithWrites(async (url, init) => {
    expect(url).toContain(`/filiais/${filialId}/produtos/${produto.id}`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).not.toHaveProperty("controleEstoque");
    expect(JSON.parse(String(init.body))).toMatchObject({ marca: null, precoVenda: "1999.90", categoriaId });
    return Response.json({ ...produto, marca: null });
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(<ProductsScreen empresaId={empresaId} filialIdVinculada={null} initialQuery={initialQuery} perfil="ADMINISTRADOR" />);
  await user.click(await screen.findByRole("button", { name: "Editar Telefone X" }));
  const dialog = within(screen.getByRole("dialog"));
  expect((dialog.getByLabelText("Marca") as HTMLInputElement).value).toBe("Korus");
  await user.clear(dialog.getByLabelText("Marca"));
  await user.click(dialog.getByRole("button", { name: "Salvar produto" }));
  expect(await screen.findByText("Produto “Telefone X” salvo com sucesso.")).toBeTruthy();
});

test("preço de custo inválido identifica o campo e associa o erro acessível sem enviar", async () => {
  let writes = 0;
  vi.stubGlobal("fetch", catalogoWithWrites(async () => { writes++; return Response.json({}); }));
  const user = userEvent.setup();
  render(<ProductsScreen empresaId={empresaId} filialIdVinculada={null} initialQuery={initialQuery} perfil="ADMINISTRADOR" />);
  await user.click(await screen.findByRole("button", { name: "Editar Telefone X" }));
  const dialog = within(screen.getByRole("dialog"));
  const cost = dialog.getByLabelText("Preço de custo (R$)");
  await user.type(cost, "-1");
  await user.click(dialog.getByRole("button", { name: "Salvar produto" }));
  expect(cost.getAttribute("aria-invalid")).toBe("true");
  const errorId = cost.getAttribute("aria-describedby");
  expect(document.getElementById(errorId!)?.textContent).toBe("Informe um valor em reais com até 9 dígitos inteiros e 2 decimais.");
  expect(writes).toBe(0);
});

test("unidades validam IMEI, exigem confirmação e tratam colisão neutra preservando os dados", async () => {
  let writes = 0;
  const request = catalogoWithWrites(async (_url, init) => {
    writes++;
    expect(JSON.parse(String(init.body))).toEqual({ produtoId: produto.id, imeis: ["490154203237518", "000000000000000"] });
    return Response.json({ message: "tenant secreto", imei: "outro IMEI" }, { status: 409 });
  });
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(<ProductsScreen empresaId={empresaId} filialIdVinculada={filialId} initialQuery={initialQuery} perfil="OPERACIONAL" />);
  await user.click(await screen.findByRole("button", { name: "Mais ações para Telefone X" }));
  await user.click(screen.getByRole("menuitem", { name: "Unidades de Telefone X" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(await dialog.findByText("Nenhuma unidade registrada")).toBeTruthy();
  const input = dialog.getByLabelText("IMEIs (opcionais, um por linha)");
  await user.type(input, "490154203237519");
  await user.click(dialog.getByRole("button", { name: "Registrar unidade" }));
  expect(await dialog.findByRole("alert")).toHaveProperty("textContent", "Informe um IMEI válido de 15 dígitos por linha, sem repetições. O dígito verificador deve ser válido.");
  expect(writes).toBe(0);
  await user.clear(input); await user.type(input, "490154203237518\n000000000000000");
  await user.click(dialog.getByRole("button", { name: "Registrar unidade" }));
  expect(writes).toBe(0);
  await user.click(dialog.getByRole("button", { name: "Confirmar registro" }));
  expect(await dialog.findByRole("alert")).toHaveProperty("textContent", "Não foi possível concluir o cadastro por conflito de dados. Revise os dados e tente novamente.");
  expect((input as HTMLTextAreaElement).value).toBe("490154203237518\n000000000000000");
  expect(screen.queryByText("tenant secreto")).toBeNull();
  expect(writes).toBe(1);
});

test("registra identidade sem IMEI, sem afirmar entrada no estoque, e atualiza após confirmação", async () => {
  const unidade = { id: "55555555-5555-4555-8555-555555555555", empresaId, filialId, produtoId: produto.id, imeis: [], conferida: false, classificacaoAtual: null, localAtualId: null, createdAt: timestamp };
  let registered = false;
  const request = catalogoWithWrites(async (_url, init) => {
    expect(JSON.parse(String(init.body))).toEqual({ produtoId: produto.id, imeis: [] });
    registered = true;
    return Response.json(unidade, { status: 201 });
  });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).includes("/unidades-fisicas?") && registered) return Response.json({ itens: [unidade], total: 1, pagina: 1, limite: 20 });
    return request(url, init);
  }));
  const user = userEvent.setup();
  render(<ProductsScreen empresaId={empresaId} filialIdVinculada={null} initialQuery={initialQuery} perfil="ADMINISTRADOR" />);
  await user.click(await screen.findByRole("button", { name: "Mais ações para Telefone X" }));
  await user.click(screen.getByRole("menuitem", { name: "Unidades de Telefone X" }));
  const dialog = within(screen.getByRole("dialog"));
  await dialog.findByText("Nenhuma unidade registrada");
  await user.click(dialog.getByRole("button", { name: "Registrar unidade" }));
  expect(dialog.getByText(/sem IMEI.*não possui desfazer/)).toBeTruthy();
  await user.click(dialog.getByRole("button", { name: "Confirmar registro" }));
  const confirmation = `Unidade ${unidade.id} registrada com sucesso.`;
  expect(await dialog.findByText(confirmation)).toBeTruthy();
  expect(screen.getAllByText(confirmation)).toHaveLength(1);
  expect(screen.getByText(confirmation).closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(await dialog.findByRole("cell", { name: unidade.id })).toBeTruthy();
  expect(dialog.getByRole("cell", { name: "Não informados" })).toBeTruthy();
  expect(dialog.getByRole("cell", { name: "23/10/2026" })).toBeTruthy();
  expect(dialog.getByRole("cell", { name: "Pendente de conferência" })).toBeTruthy();
});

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

test("importação CSV confirmada exibe o resultado somente no toast", async () => {
  const request = catalogoWithWrites(async (url) => Response.json(
    url.endsWith("/confirmar")
      ? { estado: "IMPORTADA", cabecalhos: ["nome"], erros: [], criados: 1, atualizados: 0 }
      : { estado: "PREVIA", cabecalhos: ["nome"], erros: [], revisao: "a".repeat(64), novasCategorias: [],
        linhas: [{ linha: 2, acao: "CRIAR", nome: "Capa importada", categoria: "Celulares", valores: { precoVenda: "10.00" } }] },
    { status: 201 },
  ));
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(<ProductsScreen empresaId={empresaId} filialIdVinculada={filialId} initialQuery={initialQuery} perfil="OPERACIONAL" />);
  await user.click(await screen.findByRole("button", { name: "Cadastrar em lote" }));
  const file = new File(["nome\nCapa importada"], "produtos.csv", { type: "text/csv" });
  file.arrayBuffer = async () => new TextEncoder().encode("nome\nCapa importada").buffer;
  await user.upload(screen.getByLabelText("Arquivo CSV"), file);
  await user.click(screen.getByRole("button", { name: "Gerar prévia" }));
  await user.click(await screen.findByRole("button", { name: "Confirmar importação" }));
  const message = "1 produto(s) criado(s) e 0 atualizado(s).";
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(screen.getByText(message).closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

function render(ui: ReactElement) {
  return renderView(ui, { wrapper: ToastProvider });
}
