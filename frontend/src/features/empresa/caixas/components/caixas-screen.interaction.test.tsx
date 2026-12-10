import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { CaixasScreen } from "./caixas-screen";
import { ToastProvider } from "@/components/ui/toast";

const id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const item = { id, estado: "ABERTO", abertaEm: "2026-12-08T12:00:00Z" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("a confirmação por teclado envia uma sangria e preserva os campos após rejeição", async () => {
  const usuario = userEvent.setup();
  let resolver: ((response: Response) => void) | undefined;
  let saldo = "420.00";
  const fetchCaixa = vi.fn((url: string, options?: RequestInit) => {
    if (options?.method === "POST")
      return new Promise<Response>(resolve => { resolver = resolve; });
    return Promise.resolve(Response.json(url.includes(`/${id}?`)
      ? { ...item, fechadoEm: null, fundoInicial: "420.00", saldoDinheiro: saldo, movimentos: [{
        id: "movimentacao", tipo: "FUNDO", valor: "420.00", motivo: "Troco",
        ocorridoEm: item.abertaEm, atorUsuarioId: "id-interno", atorNome: "Mariana Costa",
      }] }
      : { itens: [item], total: 1, pagina: 1, limite: 10 }));
  });
  vi.stubGlobal("fetch", fetchCaixa);
  render(<ToastProvider><CaixasScreen filialId={filial} filialNome="Centro" administrador /></ToastProvider>);
  const abrir = await screen.findByRole("button", { name: "Registrar sangria" });
  expect(screen.getByRole("heading", { name: "Movimentações recentes" })).toBeTruthy();
  expect(screen.getByText(/Mariana Costa/)).toBeTruthy();
  expect(screen.queryByText(/id-interno/)).toBeNull();
  await usuario.click(abrir);
  await usuario.click(screen.getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(document.activeElement).toBe(abrir));
  await usuario.keyboard("{Enter}");
  const valor = screen.getByLabelText("Valor em dinheiro");
  const motivo = screen.getByLabelText("Motivo (obrigatório)");
  await usuario.type(valor, "12000");
  await usuario.type(motivo, "Recolhimento");
  screen.getByRole("button", { name: "Revisar sangria" }).focus();
  await usuario.keyboard("{Enter}");
  const confirmar = await screen.findByRole("button", { name: "Confirmar sangria" });
  confirmar.focus();
  await usuario.keyboard("{Enter}{Enter}");
  const posts = fetchCaixa.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(posts).toHaveLength(1);
  expect(JSON.parse(String(posts[0][1]?.body))).toMatchObject({ valor: "120.00", motivo: "Recolhimento", chaveIdempotencia: expect.any(String) });
  saldo = "100.00";
  resolver?.(Response.json({ code: "SALDO_INSUFICIENTE" }, { status: 409 }));
  expect((await screen.findByRole("alert")).textContent).toContain("O valor supera o saldo disponível em dinheiro");
  expect(within(screen.getByRole("region", { name: "Notificações" })).getByText(/O valor supera o saldo/)).toBeTruthy();
  expect((valor as HTMLInputElement).value).toBe("R$ 120,00");
  expect((motivo as HTMLTextAreaElement).value).toBe("Recolhimento");
  await waitFor(() => expect(screen.getAllByText("R$ 100,00").length).toBeGreaterThan(0));
});

test("o operacional recebe somente a disponibilidade de caixas abertos", async () => {
  const fetchCaixa = vi.fn<typeof fetch>().mockImplementation(async () => Response.json([item]));
  vi.stubGlobal("fetch", fetchCaixa);
  render(<CaixasScreen filialId={filial} administrador={false} />);
  expect(await screen.findByText("Caixa CCCCCCCC")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /abrir caixa|consultar caixa|registrar sangria|reforçar fundo/i })).toBeNull();
  expect(fetchCaixa.mock.calls[0][0]).toContain("estado=ABERTO");
});

test("confirma a abertura apenas no Toast, depois da resposta da API", async () => {
  const usuario = userEvent.setup();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (_url, options) =>
    options?.method === "POST"
      ? Response.json({ caixa: item }, { status: 201 })
      : Response.json({ itens: [], total: 0, pagina: 1, limite: 10 }),
  ));
  render(<ToastProvider><CaixasScreen filialId={filial} filialNome="Centro" administrador /></ToastProvider>);
  await usuario.click(screen.getByRole("button", { name: "Abrir caixa" }));
  expect(screen.queryByText("Caixa aberto", { exact: true })).toBeNull();
  await usuario.click(screen.getByRole("button", { name: "Confirmar abertura" }));
  const aviso = await within(screen.getByRole("region", { name: "Notificações" })).findByText("Caixa aberto");
  expect(screen.getAllByText("Caixa aberto", { exact: true })).toEqual([aviso]);
});
