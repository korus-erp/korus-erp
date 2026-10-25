import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { LocaisScreen } from "./locais-screen";
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const local = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", codigo: "A", descricao: "Depósito", ativo: true, protegido: false };
const protegido = { ...local, id: filial, codigo: "NAO_ALOCADO", descricao: "Não alocado", protegido: true };
function mockBackend(mutation: (url: string, body: Record<string, unknown>) => Promise<Response>) {
  const requests = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost:3000");
    if (init?.method && init.method !== "GET") return mutation(url.pathname, JSON.parse(String(init.body)));
    if (url.pathname.endsWith("/filiais")) return Response.json([{ id: filial, nome: "Centro" }]);
    const itens = url.pathname.endsWith("/produtos") ? [{ id: filial, nome: "Cabo", controleEstoque: "QUANTIDADE" }]
      : url.pathname.endsWith("/saldos") || url.pathname.endsWith("/movimentos") ? [] : [local, protegido];
    return Response.json({ itens, total: itens.length, pagina: 1, limite: 20 });
  });
  vi.stubGlobal("fetch", requests); return requests;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.replace.mockReset(); });

test("cadastro usa a filial da navbar sem seletor duplicado e apresenta locais em tabela", async () => {
  const backend = mockBackend(async () => Response.json({}));
  render(<LocaisScreen administrador filialVinculada={null} inicial={{ filialId: filial }} />);
  const tabela = await screen.findByRole("table", { name: "Locais da filial" });
  await within(tabela).findByRole("cell", { name: "Depósito" });
  expect(within(tabela).getAllByRole("columnheader").map(item => item.textContent)).toEqual(["Código", "Descrição", "Estado", "Ações"]);
  expect(within(tabela).getAllByRole("row")).toHaveLength(3);
  expect(screen.getByRole("form", { name: "Cadastrar ou editar local" }).compareDocumentPosition(tabela) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Filial ativa" })).toBeNull();
  expect(backend.mock.calls.every(([input]) => new URL(input, "http://localhost:3000").searchParams.get("filialId") === filial)).toBe(true);
  expect(within(tabela).getByRole("button", { name: "Editar A" })).toBeTruthy();
  expect(within(tabela).queryByRole("button", { name: "Editar NAO_ALOCADO" })).toBeNull();
});

test("sem filial selecionada orienta a usar a navbar e não consulta dados", () => {
  const backend = mockBackend(async () => Response.json({}));
  render(<LocaisScreen administrador filialVinculada={null} />);
  expect(screen.getByText("Selecione uma filial para consultar locais de estoque")).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(backend).not.toHaveBeenCalled();
});

test("busca de locais aplica texto e estado somente ao confirmar e volta à primeira página", async () => {
  const backend = mockBackend(async () => Response.json({}));
  const user = userEvent.setup();
  render(<LocaisScreen administrador filialVinculada={filial} inicial={{ pagina: "2" }} />);
  await screen.findByRole("cell", { name: "Depósito" });
  backend.mockClear(); router.replace.mockClear();
  const form = within(screen.getByRole("form", { name: "Buscar locais cadastrados" }));
  await user.type(form.getByLabelText("Pesquisar código ou descrição"), "Depósito");
  await user.selectOptions(form.getByLabelText("Estado"), "true");
  await new Promise(resolve => setTimeout(resolve, 250));
  expect(backend).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  await user.click(form.getByRole("button", { name: "Buscar" }));
  await waitFor(() => expect(backend.mock.calls.some(([input]) => {
    const url = new URL(input, "http://localhost:3000");
    return url.pathname.endsWith("/locais") && url.searchParams.get("pagina") === "1" && url.searchParams.get("busca") === "Depósito" && url.searchParams.get("ativo") === "true";
  })).toBe(true));
});

test("buscar saldos aplica produto e local ao saldo e histórico e apresenta tabela com quantidade", async () => {
  const backend = mockBackend(async () => Response.json({}));
  const original = backend.getMockImplementation()!;
  backend.mockImplementation(async (input: string, init?: RequestInit) => {
    if (new URL(input, "http://localhost:3000").pathname.endsWith("/saldos")) return Response.json({ itens: [{ produtoId: filial, localId: local.id, produto: "Cabo", local: "Depósito", quantidade: 8 }], total: 1, pagina: 1, limite: 20 });
    return original(input, init);
  });
  const user = userEvent.setup();
  render(<LocaisScreen administrador filialVinculada={filial} />);
  const tabela = within(screen.getByRole("table", { name: "Saldos por local" }));
  await tabela.findByRole("cell", { name: "8" });
  expect(tabela.getAllByRole("columnheader").map(item => item.textContent)).toEqual(["Produto", "Local", "Quantidade"]);
  const form = within(screen.getByRole("form", { name: "Buscar produtos e saldos por local" }));
  backend.mockClear();
  await user.selectOptions(form.getByLabelText("Filtrar produto"), filial);
  await user.selectOptions(form.getByLabelText("Filtrar local"), local.id);
  expect(backend).not.toHaveBeenCalled();
  await user.click(form.getByRole("button", { name: "Buscar" }));
  await waitFor(() => {
    for (const recurso of ["saldos", "movimentos"]) expect(backend.mock.calls.some(([input]) => {
      const url = new URL(input, "http://localhost:3000");
      return url.pathname.endsWith(`/${recurso}`) && url.searchParams.get("produtoId") === filial && url.searchParams.get("localId") === local.id && url.searchParams.get("pagina") === "1";
    })).toBe(true);
  });
});

test("limpar buscas remove os filtros de cada área sem apagar o cadastro ou trocar a filial", async () => {
  const backend = mockBackend(async () => Response.json({}));
  const user = userEvent.setup();
  render(<LocaisScreen administrador filialVinculada={filial} inicial={{ busca: "Depósito", ativo: "true", pagina: "2", produtoId: filial, localId: local.id }} />);
  await screen.findByRole("cell", { name: "Depósito" });
  await user.type(screen.getByLabelText("Descrição"), "Novo local em preenchimento");
  const locaisForm = within(screen.getByRole("form", { name: "Buscar locais cadastrados" }));
  const saldosForm = within(screen.getByRole("form", { name: "Buscar produtos e saldos por local" }));
  backend.mockClear();
  await user.click(locaisForm.getByRole("button", { name: "Limpar Busca" }));
  expect((locaisForm.getByLabelText("Pesquisar código ou descrição") as HTMLInputElement).value).toBe("");
  expect((locaisForm.getByLabelText("Estado") as HTMLSelectElement).value).toBe("");
  expect((screen.getByLabelText("Descrição") as HTMLInputElement).value).toBe("Novo local em preenchimento");
  expect((saldosForm.getByLabelText("Filtrar produto") as HTMLSelectElement).value).toBe(filial);
  await waitFor(() => expect(backend.mock.calls.some(([input]) => {
    const url = new URL(input, "http://localhost:3000");
    return url.pathname.endsWith("/locais") && url.searchParams.get("pagina") === "1" && !url.searchParams.has("busca") && !url.searchParams.has("ativo") && url.searchParams.get("filialId") === filial;
  })).toBe(true));
  await user.type(saldosForm.getByLabelText("Pesquisar produto para seleção"), "Cabo");
  await user.type(saldosForm.getByLabelText("Pesquisar local para seleção"), "Depósito");
  backend.mockClear();
  await user.click(saldosForm.getByRole("button", { name: "Limpar Busca" }));
  for (const label of ["Pesquisar produto para seleção", "Pesquisar local para seleção", "Filtrar produto", "Filtrar local"]) {
    expect((saldosForm.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value).toBe("");
  }
  await waitFor(() => {
    for (const recurso of ["saldos", "movimentos"]) expect(backend.mock.calls.some(([input]) => {
      const url = new URL(input, "http://localhost:3000");
      return url.pathname.endsWith(`/${recurso}`) && !url.searchParams.has("produtoId") && !url.searchParams.has("localId") && url.searchParams.get("pagina") === "1" && url.searchParams.get("filialId") === filial;
    })).toBe(true);
  });
  const url = new URL(String(router.replace.mock.calls.at(-1)?.[0]), "http://localhost:3000");
  expect(url.searchParams.has("busca")).toBe(false);
  expect(url.searchParams.has("ativo")).toBe(false);
  expect(url.searchParams.has("produtoId")).toBe(false);
  expect(url.searchParams.has("localId")).toBe(false);
  expect((screen.getByLabelText("Descrição") as HTMLInputElement).value).toBe("Novo local em preenchimento");
});

test("troca de contexto da navbar reinicia a edição e consulta a nova filial", async () => {
  const outraFilial = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const backend = mockBackend(async () => Response.json({}));
  const user = userEvent.setup();
  const { rerender } = render(<LocaisScreen key={filial} administrador filialVinculada={null} inicial={{ filialId: filial }} />);
  await user.click(await screen.findByRole("button", { name: "Editar A" }));
  expect(screen.getByRole("button", { name: "Salvar descrição" })).toBeTruthy();
  backend.mockClear();
  rerender(<LocaisScreen key={outraFilial} administrador filialVinculada={null} inicial={{ filialId: outraFilial }} />);
  expect(screen.queryByRole("button", { name: "Salvar descrição" })).toBeNull();
  expect((screen.getByLabelText("Descrição") as HTMLInputElement).value).toBe("");
  await screen.findByRole("cell", { name: "Depósito" });
  expect(backend.mock.calls.every(([input]) => new URL(input, "http://localhost:3000").searchParams.get("filialId") === outraFilial)).toBe(true);
  expect(router.replace).toHaveBeenLastCalledWith(`/app/locais?filialId=${outraFilial}&pagina=1`, { scroll: false });
});
test("operacional consulta, mas não recebe cadastro ou ações de estado", async () => {
  mockBackend(async () => Response.json({}));
  render(<LocaisScreen administrador={false} filialVinculada={filial} />);
  await screen.findByRole("cell", { name: "NAO_ALOCADO" });
  expect(screen.queryByRole("button", { name: "Novo local" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Inativar A" })).toBeNull();
  expect((screen.getByLabelText("Local de origem") as HTMLSelectElement).value).toBe("");
});
test("inativação exige confirmação; falha preserva dados da edição", async () => {
  const mutation = vi.fn(async () => Response.json({ code: "CONFLICT" }, { status: 409 }));
  mockBackend(mutation);
  const user = userEvent.setup();
  render(<LocaisScreen administrador filialVinculada={filial} />);
  await user.click(await screen.findByRole("button", { name: "Inativar A" }));
  expect(mutation).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Confirmar mudança de estado" }));
  await waitFor(() => expect(mutation).toHaveBeenCalledTimes(1));
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  await user.click(screen.getByRole("button", { name: "Editar A" }));
  fireEvent.change(screen.getByLabelText("Descrição"), { target: { value: "Depósito novo" } });
  await user.click(screen.getByRole("button", { name: "Salvar descrição" }));
  await waitFor(() => expect(mutation).toHaveBeenCalledTimes(2));
  expect((screen.getByLabelText("Descrição") as HTMLInputElement).value).toBe("Depósito novo");
  expect((screen.getByLabelText("Código") as HTMLInputElement).disabled).toBe(true);
});
test("resultado incerto conserva a chave idempotente na repetição do mesmo movimento", async () => {
  const bodies: Record<string, unknown>[] = [];
  mockBackend(async (_url, body) => { bodies.push(body); return Response.json({}, { status: 503 }); });
  const user = userEvent.setup();
  render(<LocaisScreen administrador={false} filialVinculada={filial} />);
  await screen.findByRole("cell", { name: "NAO_ALOCADO" });
  await user.selectOptions(screen.getByLabelText("Produto"), filial);
  await user.selectOptions(screen.getByLabelText("Local de origem"), filial);
  await user.selectOptions(screen.getByLabelText("Local de destino"), local.id);
  await user.click(screen.getByRole("button", { name: "Confirmar movimentação" }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  await waitFor(() => expect((screen.getByRole("button", { name: "Confirmar movimentação" }) as HTMLButtonElement).disabled).toBe(false));
  await user.click(screen.getByRole("button", { name: "Confirmar movimentação" }));
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[0].chaveIdempotencia).toBe(bodies[1].chaveIdempotencia);
});

test("pesquisar destino mantém a origem selecionada e permite movimentar", async () => {
  const mutation = vi.fn(async () => Response.json({}));
  const backend = mockBackend(mutation);
  backend.mockImplementation(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost:3000");
    if (init?.method && init.method !== "GET") return mutation();
    const itens = url.pathname.endsWith("/produtos")
      ? [{ id: filial, nome: "Cabo", controleEstoque: "QUANTIDADE" }]
      : url.pathname.endsWith("/saldos") || url.pathname.endsWith("/movimentos") ? []
      : url.searchParams.get("busca") === "Depósito" ? [local] : [protegido];
    return Response.json({ itens, total: itens.length, pagina: 1, limite: 20 });
  });
  const user = userEvent.setup();
  render(<LocaisScreen administrador={false} filialVinculada={filial} />);
  await screen.findByRole("cell", { name: "NAO_ALOCADO" });
  await user.selectOptions(screen.getByLabelText("Produto"), filial);
  await user.selectOptions(screen.getByLabelText("Local de origem"), protegido.id);
  await user.type(screen.getByLabelText("Pesquisar local para seleção"), "Depósito");
  await user.click(within(screen.getByRole("form", { name: "Buscar produtos e saldos por local" })).getByRole("button", { name: "Buscar" }));
  await waitFor(() => expect(screen.getByLabelText("Local de destino").querySelector(`option[value="${local.id}"]`)).toBeTruthy());
  expect((screen.getByLabelText("Local de origem") as HTMLSelectElement).value).toBe(protegido.id);
  await user.selectOptions(screen.getByLabelText("Local de destino"), local.id);
  await user.click(screen.getByRole("button", { name: "Confirmar movimentação" }));
  await waitFor(() => expect(mutation).toHaveBeenCalledTimes(1));
});

test("correção de movimento fora dos resultados mantém produto e locais identificados", async () => {
  const movimento = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", produtoId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    produto: "Produto fora da pesquisa", origemLocalId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    destinoLocalId: "ffffffff-ffff-4fff-8fff-ffffffffffff", origem: "Depósito antigo", destino: "Balcão antigo",
    quantidade: 2, ocorridoEm: "2026-10-23T12:00:00Z", responsavel: "Operador", movimentoOriginalId: null };
  const bodies: Record<string, unknown>[] = [];
  const backend = mockBackend(async () => Response.json({}));
  backend.mockImplementation(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost:3000");
    if (init?.method && init.method !== "GET") { bodies.push(JSON.parse(String(init.body))); return Response.json({}); }
    const itens = url.pathname.endsWith("/produtos") ? [] : url.pathname.endsWith("/movimentos") ? [movimento]
      : url.pathname.endsWith("/saldos") ? [] : [local, protegido];
    return Response.json({ itens, total: itens.length, pagina: 1, limite: 20 });
  });
  const user = userEvent.setup();
  render(<LocaisScreen administrador={false} filialVinculada={filial} />);
  await user.click(await screen.findByRole("button", { name: "Corrigir movimentação" }));
  const tabela = within(screen.getByRole("table", { name: "Movimentações entre locais" }));
  expect(tabela.getAllByRole("columnheader").map(item => item.textContent)).toEqual(["Data e hora", "Produto", "Origem", "Destino", "Quantidade", "Responsável", "Correção", "Ação"]);
  expect(tabela.getByRole("cell", { name: "Produto fora da pesquisa" })).toBeTruthy();
  expect(tabela.getByRole("cell", { name: "Operador" })).toBeTruthy();
  expect(tabela.queryByText(/cccccccc/)).toBeNull();
  expect((screen.getByLabelText("Produto") as HTMLSelectElement).value).toBe(movimento.produtoId);
  expect((screen.getByLabelText("Local de origem") as HTMLSelectElement).value).toBe(movimento.destinoLocalId);
  expect((screen.getByLabelText("Local de destino") as HTMLSelectElement).value).toBe(movimento.origemLocalId);
  await user.type(screen.getByLabelText("Justificativa da correção"), "Conferência física");
  await user.click(screen.getByRole("button", { name: "Confirmar movimentação" }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject({ produtoId: movimento.produtoId, origemLocalId: movimento.destinoLocalId,
    destinoLocalId: movimento.origemLocalId, quantidade: 2, movimentoOriginalId: movimento.id, justificativa: "Conferência física" });
});
