import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { PdvScreen } from "./pdv-screen";

const filialId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const caixa = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", estado: "ABERTO", abertaEm: "2026-12-08T12:00:00Z" };
const venda = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", caixaId: caixa.id, estado: "EM_ANDAMENTO",
  versao: 2, expiraEm: null, itens: [], subtotal: "0.00", cliente: null };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("revisar cliente repõe documento, nome e telefone informados", async () => {
  let vinculado = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    if (new URL(url, "http://localhost").pathname.endsWith("/cliente")) {
      vinculado = true; return Response.json({ venda, repetida: false });
    }
    if (init?.method === "POST") return Response.json({ venda, repetida: false });
    return Response.json({ ...venda, cliente: vinculado ? { id: "cliente", nome: "Ana", cpf: "***.***.***-25" } : null });
  }));
  const usuario = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados filialId={filialId} vendedor="Marina" /></ToastProvider>);
  await usuario.selectOptions(await screen.findByLabelText("Caixa aberto"), caixa.id);
  await usuario.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await usuario.click(await screen.findByRole("button", { name: "Identificar cliente" }));
  await usuario.type(screen.getByLabelText("CPF ou CNPJ"), "52998224725");
  await usuario.type(screen.getByLabelText("Nome ou razão social (opcional)"), "Ana");
  await usuario.type(screen.getByLabelText("Telefone (opcional)"), "11987654321");
  await usuario.click(screen.getByRole("button", { name: "Vincular cliente" }));
  await usuario.click(await screen.findByRole("button", { name: "Revisar cliente" }));
  expect(screen.getByLabelText<HTMLInputElement>("CPF ou CNPJ").value).toBe("52998224725");
  expect(screen.getByLabelText<HTMLInputElement>("Nome ou razão social (opcional)").value).toBe("Ana");
  expect(screen.getByLabelText<HTMLInputElement>("Telefone (opcional)").value.replace(/\D/g, "")).toBe("11987654321");
});

test("só volta à seleção de caixa após confirmação e repete cancelamento incerto com a mesma chave", async () => {
  const cancelamentos: { chaveIdempotencia: string; versaoEsperada: number }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    const path = new URL(url, "http://localhost").pathname;
    if (path.endsWith("/cancelamento")) {
      cancelamentos.push(JSON.parse(String(init?.body)));
      if (cancelamentos.length === 1) return Response.json({}, { status: 503 });
      return Response.json({ venda: { ...venda, estado: "CANCELADA" }, repetida: true });
    }
    if (init?.method === "POST") return Response.json({ venda, repetida: false }, { status: 201 });
    return Response.json(venda);
  }));

  const usuario = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados filialId={filialId} filialNome="Centro" vendedor="Marina" /></ToastProvider>);
  await usuario.selectOptions(await screen.findByRole("combobox", { name: "Caixa aberto" }), caixa.id);
  await usuario.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await usuario.click(await screen.findByRole("button", { name: "Cancelar atendimento" }));
  const dialogo = await screen.findByRole("dialog", { name: "Cancelar atendimento?" });
  await usuario.click(within(dialogo).getByRole("button", { name: "Confirmar cancelamento" }));
  expect((await within(dialogo).findByRole("alert")).textContent).toMatch(/Tente novamente/);
  expect(screen.queryByRole("heading", { name: "Selecionar caixa" })).toBeNull();

  await usuario.click(within(dialogo).getByRole("button", { name: "Confirmar cancelamento" }));
  const titulo = await screen.findByRole("heading", { name: "Selecionar caixa" });
  await waitFor(() => expect(document.activeElement).toBe(titulo));
  expect((await screen.findByRole<HTMLSelectElement>("combobox", { name: "Caixa aberto" })).value).toBe("");
  expect(cancelamentos).toEqual([
    { chaveIdempotencia: expect.any(String), versaoEsperada: 2 },
    { chaveIdempotencia: cancelamentos[0].chaveIdempotencia, versaoEsperada: 2 },
  ]);
});

test("inicia atendimento sem controles ou consultas cadastrais quando Clientes está desabilitado", async () => {
  const requisitar = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/empresa/caixas?")) return Response.json([caixa]);
    return init?.method === "POST"
      ? Response.json({ venda, repetida: false }, { status: 201 })
      : Response.json(venda);
  });
  vi.stubGlobal("fetch", requisitar);
  const usuario = userEvent.setup();
  render(<ToastProvider><PdvScreen clientesHabilitados={false} filialId={filialId} vendedor="Marina" /></ToastProvider>);
  await usuario.selectOptions(await screen.findByLabelText("Caixa aberto"), caixa.id);
  await usuario.click(screen.getByRole("button", { name: "Iniciar atendimento" }));
  await screen.findByRole("button", { name: "Cancelar atendimento" });
  expect(screen.queryByRole("button", { name: /identificar cliente|revisar cliente/i })).toBeNull();
  expect(requisitar.mock.calls.every(([url]) => !url.includes("cliente"))).toBe(true);
});
