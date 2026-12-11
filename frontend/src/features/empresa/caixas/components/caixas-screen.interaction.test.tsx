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
  expect(screen.getByRole("heading", { name: "Histórico de movimentações" })).toBeTruthy();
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

test("Consultar mantém o detalhe ligado à listagem e exibe todo o histórico em ordem decrescente", async () => {
  const usuario = userEvent.setup();
  vi.stubGlobal("matchMedia", (media: string) => ({
    media, matches: media === "(max-width: 1279px)", addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  const tipos = ["FUNDO", "FUNDO", "PAGAMENTO_OS", "PAGAMENTO_OS", "PAGAMENTO_OS", "SANGRIA"];
  const movimentos = tipos.map((tipo, i) => ({
    id: String(i), tipo, ocorridoEm: `2026-12-08T1${i}:00:00Z`, meio: "DINHEIRO",
    valor: "10.00", motivo: i === 0 ? "Troco de abertura" : null, atorNome: "Mariana Costa",
  }));
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async url => Response.json(String(url).includes(`/${id}?`)
    ? { ...item, abertaPorNome: "Mariana Costa", fundoInicial: "10.00", movimentos, fechamento: null }
    : { itens: [item], total: 1, pagina: 1, limite: 10 })));
  render(<CaixasScreen filialId={filial} administrador />);
  const consultar = await screen.findByRole("button", { name: "Consultar Caixa CCCCCCCC" });
  await usuario.click(consultar);
  expect(consultar).toBe(screen.getByRole("button", { name: "Consultar Caixa CCCCCCCC" }));
  const historico = await screen.findByRole("list", { name: "Histórico de movimentações" });
  const registros = within(historico).getAllByRole("listitem");
  expect(registros).toHaveLength(6);
  expect(registros[0].textContent).toContain("Sangria");
  expect(registros[5].textContent).toContain("Troco de abertura");
});

test("fecha com quatro contagens, repete a mesma tentativa em caso de falha e mostra o resultado da API", async () => {
  const usuario = userEvent.setup();
  const detalhe = { ...item, fundoInicial: "200.00", movimentos: [
    { id: "fundo", tipo: "FUNDO", meio: "DINHEIRO", valor: "200.00", ocorridoEm: item.abertaEm },
    { id: "sangria", tipo: "SANGRIA", meio: "DINHEIRO", valor: "50.00", ocorridoEm: "2026-12-08T13:00:00Z" },
    { id: "os", tipo: "PAGAMENTO_OS", meio: "PIX", valor: "32.15", ocorridoEm: "2026-12-08T14:00:00Z" },
  ], fechamento: null };
  const fechamento = { fechadoEm: "2026-12-08T21:00:00Z", contagens: {
    DINHEIRO: { esperado: "150.00", contado: "145.00", diferenca: "-5.00" },
    PIX: { esperado: "32.15", contado: "35.15", diferenca: "3.00" },
    CARTAO_DEBITO: { esperado: "0.00", contado: "0.00", diferenca: "0.00" },
    CARTAO_CREDITO: { esperado: "0.00", contado: "0.00", diferenca: "0.00" },
  } };
  let fechado = false;
  let falhaNaConsulta = false;
  let resolver: ((resposta: Response) => void) | undefined;
  const fetchCaixa = vi.fn<typeof fetch>().mockImplementation(async (url, options) => {
    if (options?.method === "POST") return new Promise<Response>(resolve => { resolver = resolve; });
    const caixa = fechado ? { ...item, estado: "FECHADO" } : item;
    if (String(url).includes(`/${id}?`)) {
      if (falhaNaConsulta) return Response.json({}, { status: 503 });
      return Response.json(fechado ? { ...detalhe, ...caixa, fechamento, fechadoEm: fechamento.fechadoEm } : detalhe);
    }
    return Response.json({ itens: [caixa], total: 1, pagina: 1, limite: 10 });
  });
  vi.stubGlobal("fetch", fetchCaixa);
  render(<ToastProvider><CaixasScreen filialId={filial} filialNome="Centro" administrador /></ToastProvider>);
  await usuario.click(await screen.findByRole("button", { name: "Consultar Caixa CCCCCCCC" }));
  expect(screen.getByText("Recebimentos de OS").nextElementSibling?.textContent).toBe("R$ 32,15");
  expect(screen.queryByText("Dinheiro esperado")).toBeNull();
  await usuario.click(screen.getByRole("button", { name: "Fechar caixa" }));
  const revisar = screen.getByRole("button", { name: "Revisar fechamento" });
  await usuario.click(revisar);
  expect(screen.getAllByText("Informe um valor válido, mesmo que seja zero.")).toHaveLength(4);
  expect(document.activeElement).toBe(screen.getByLabelText("Dinheiro"));
  for (const [meio, valor] of [["Dinheiro", "14500"], ["PIX", "3515"], ["Cartão de débito", "0"], ["Cartão de crédito", "0"]])
    await usuario.type(screen.getByLabelText(meio), valor);
  await usuario.click(revisar);
  let dialog = await screen.findByRole("dialog", { name: "Confirmar fechamento" });
  expect(within(dialog).getByText(/irreversível/)).toBeTruthy();
  const confirmar = within(dialog).getByRole("button", { name: "Confirmar fechamento" });
  confirmar.focus();
  await usuario.keyboard("{Enter}{Enter}");
  const posts = () => fetchCaixa.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts()).toHaveLength(1);
  expect(String(posts()[0][0])).toBe(`/api/empresa/caixas/${id}/fechamento?filialId=${filial}`);
  expect(JSON.parse(String(posts()[0][1]?.body))).toEqual({
    chaveIdempotencia: expect.any(String),
    contagens: { DINHEIRO: "145.00", PIX: "35.15", CARTAO_DEBITO: "0.00", CARTAO_CREDITO: "0.00" },
  });
  resolver?.(Response.json({}, { status: 503 }));
  expect((await screen.findByRole("alert")).textContent).toContain("reenvie as mesmas contagens");
  await usuario.click(revisar);
  dialog = await screen.findByRole("dialog", { name: "Confirmar fechamento" });
  await usuario.click(within(dialog).getByRole("button", { name: "Confirmar fechamento" }));
  expect(posts()).toHaveLength(2);
  expect(posts()[1][1]?.body).toBe(posts()[0][1]?.body);
  fechado = true;
  falhaNaConsulta = true;
  resolver?.(Response.json({ fechamento }, { status: 201 }));
  const resultado = await screen.findByRole("table", { name: "Conferência registrada" });
  expect(within(resultado).getByText("− R$ 5,00 · Falta")).toBeTruthy();
  expect(within(resultado).getByText("+ R$ 3,00 · Sobra")).toBeTruthy();
  expect(within(resultado).getAllByText("Sem divergência")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: /^Fechar caixa$|Registrar sangria|Reforçar fundo/ })).toBeNull();
  const tentarNovamente = await screen.findByRole("button", { name: "Tentar novamente" });
  expect(screen.queryByRole("table", { name: "Histórico de movimentações" })).toBeNull();
  falhaNaConsulta = false;
  await usuario.click(tentarNovamente);
  expect(await screen.findByRole("table", { name: "Histórico de movimentações" })).toBeTruthy();
});

test("mostra acesso negado sem exibir histórico quando a consulta do detalhe recebe 403", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async url => String(url).includes(`/${id}?`)
    ? Response.json({}, { status: 403 })
    : Response.json({ itens: [{ ...item, estado: "FECHADO" }], total: 1, pagina: 1, limite: 10 })));
  render(<ToastProvider><CaixasScreen filialId={filial} administrador /></ToastProvider>);
  expect(await screen.findByText("Você não tem acesso ao histórico deste caixa.")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Histórico de movimentações" })).toBeNull();
});

test("devolve o foco a Voltar ao detalhe se o caixa ficar indisponível durante a confirmação", async () => {
  const usuario = userEvent.setup();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    if (init?.method === "POST") return Response.json({}, { status: 409 });
    if (String(url).includes(`/${id}?`))
      return Response.json({ ...item, fundoInicial: "0.00", movimentos: [], fechamento: null });
    return Response.json({ itens: [item], total: 1, pagina: 1, limite: 10 });
  }));
  render(<CaixasScreen filialId={filial} administrador />);
  await usuario.click(await screen.findByRole("button", { name: "Fechar caixa" }));
  for (const meio of ["Dinheiro", "PIX", "Cartão de débito", "Cartão de crédito"])
    await usuario.type(screen.getByLabelText(meio), "0");
  await usuario.click(screen.getByRole("button", { name: "Revisar fechamento" }));
  await usuario.click(await screen.findByRole("button", { name: "Confirmar fechamento" }));
  const voltar = await screen.findByRole("button", { name: "Voltar ao detalhe" });
  await waitFor(() => expect(document.activeElement).toBe(voltar));
});

test("confirma a abertura apenas no Toast, depois da resposta da API", async () => {
  const usuario = userEvent.setup();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (url, options) =>
    options?.method === "POST"
      ? Response.json({ caixa: item }, { status: 201 })
      : String(url).includes(`/${id}?`)
        ? Response.json({ ...item, fundoInicial: "0.00", fechamento: null, movimentos: [] })
      : Response.json({ itens: [], total: 0, pagina: 1, limite: 10 }),
  ));
  render(<ToastProvider><CaixasScreen filialId={filial} filialNome="Centro" administrador /></ToastProvider>);
  await usuario.click(screen.getByRole("button", { name: "Abrir caixa" }));
  expect(screen.queryByText("Caixa aberto", { exact: true })).toBeNull();
  await usuario.click(screen.getByRole("button", { name: "Confirmar abertura" }));
  const aviso = await within(screen.getByRole("region", { name: "Notificações" })).findByText("Caixa aberto");
  expect(screen.getAllByText("Caixa aberto", { exact: true })).toEqual([aviso]);
});
