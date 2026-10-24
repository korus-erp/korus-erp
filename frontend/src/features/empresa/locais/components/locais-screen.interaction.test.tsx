import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
test("operacional consulta, mas não recebe cadastro ou ações de estado", async () => {
  mockBackend(async () => Response.json({}));
  render(<LocaisScreen administrador={false} filialVinculada={filial} />);
  await screen.findByRole("cell", { name: "NAO_ALOCADO" });
  expect(screen.queryByRole("button", { name: "Cadastrar local" })).toBeNull();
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
  await user.click(await screen.findByRole("button", { name: "Corrigir movimento cccccccc" }));
  expect((screen.getByLabelText("Produto") as HTMLSelectElement).value).toBe(movimento.produtoId);
  expect((screen.getByLabelText("Local de origem") as HTMLSelectElement).value).toBe(movimento.destinoLocalId);
  expect((screen.getByLabelText("Local de destino") as HTMLSelectElement).value).toBe(movimento.origemLocalId);
  await user.type(screen.getByLabelText("Justificativa da correção"), "Conferência física");
  await user.click(screen.getByRole("button", { name: "Confirmar movimentação" }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject({ produtoId: movimento.produtoId, origemLocalId: movimento.destinoLocalId,
    destinoLocalId: movimento.origemLocalId, quantidade: 2, movimentoOriginalId: movimento.id, justificativa: "Conferência física" });
});
