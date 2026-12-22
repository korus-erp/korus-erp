import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { ModulosEmpresaSection } from "./modulos-empresa-section";
import type { ConfiguracaoModular } from "../model/modulos-empresa";

vi.mock("next/navigation", () => {
  const router = { replace: vi.fn() };
  return { useRouter: () => router };
});

const empresaId = "a1b4ff10-65af-40ca-b167-8dca2efffb15";
const semImpedimentos = { impedimentosAtivacao: [], impedimentosDesativacao: [] };
const config: ConfiguracaoModular = {
  empresaId, versao: "1", modulos: [
    { codigo: "CATALOGO", rotulo: "Catálogo", disponivel: true, habilitado: true, dependencias: [], ...semImpedimentos },
    { codigo: "ESTOQUE", rotulo: "Estoque", disponivel: true, habilitado: true, dependencias: ["CATALOGO"], ...semImpedimentos },
    { codigo: "VENDAS_CAIXA", rotulo: "Vendas e Caixa", disponivel: true, habilitado: true, dependencias: ["ESTOQUE"], ...semImpedimentos },
    { codigo: "WHITE_LABEL", rotulo: "White-label", disponivel: false, habilitado: false, dependencias: [],
      ...semImpedimentos, impedimentosAtivacao: [{ tipo: "INDISPONIVEL" }] },
  ],
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function abrir() {
  render(<ToastProvider><ModulosEmpresaSection empresaId={empresaId} /></ToastProvider>);
}

it("renderiza fundação, disponibilidade e dependências e envia apenas o lote confirmado", async () => {
  const user = userEvent.setup();
  const resposta = Promise.withResolvers<Response>();
  const requisitar = vi.fn(async (_url: string, opcoes?: RequestInit) =>
    opcoes?.method === "PATCH" ? resposta.promise : Response.json(config));
  vi.stubGlobal("fetch", requisitar);
  abrir();
  const estoque = await screen.findByRole<HTMLInputElement>("switch", { name: "Habilitar Estoque" });
  const vendas = screen.getByRole<HTMLInputElement>("switch", { name: "Habilitar Vendas e Caixa" });
  const revisar = screen.getByRole<HTMLButtonElement>("button", { name: "Revisar alterações" });
  expect(screen.getByText("Sempre habilitada")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("switch", { name: "Habilitar White-label" }).disabled).toBe(true);
  expect(revisar.disabled).toBe(true);
  estoque.focus();
  await user.keyboard(" ");
  expect(estoque.checked).toBe(false);
  expect(vendas.checked).toBe(true);
  expect(screen.getByText("Vendas e Caixa exige Estoque habilitado.")).toBeTruthy();
  expect(revisar.disabled).toBe(true);

  await user.click(vendas);
  expect(revisar.disabled).toBe(false);
  await user.click(revisar);
  const dialogo = screen.getByRole("dialog");
  const confirmar = within(dialogo).getByRole<HTMLButtonElement>("button", { name: "Confirmar alterações" });
  expect(within(dialogo).queryByRole("textbox")).toBeNull();
  expect(requisitar).toHaveBeenCalledTimes(1);
  await user.click(confirmar);
  expect(requisitar).toHaveBeenLastCalledWith(expect.stringContaining("/modulos"), expect.objectContaining({
    method: "PATCH",
    body: JSON.stringify({
      versaoEsperada: "1",
      alteracoes: [{ codigo: "ESTOQUE", habilitado: false }, { codigo: "VENDAS_CAIXA", habilitado: false }],
    }),
  }));
  fireEvent.click(confirmar);
  expect(requisitar).toHaveBeenCalledTimes(2);
  resposta.resolve(Response.json({ ...config, versao: "2", modulos: config.modulos.map((item) => ({
    ...item, habilitado: item.codigo === "CATALOGO",
  })) }));
  await screen.findByText("Versão 2");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("consulta a versão mais recente após 409 e exige um novo lote", async () => {
  let atualizado = false;
  const requisitar = vi.fn(async (_url: string, opcoes?: RequestInit) => {
    if (opcoes?.method === "PATCH") {
      atualizado = true;
      return Response.json({ code: "CONFLICT" }, { status: 409 });
    }
    return Response.json({ ...config, versao: atualizado ? "2" : "1" });
  });
  vi.stubGlobal("fetch", requisitar);
  abrir();
  await userEvent.click(await screen.findByRole("switch", { name: "Habilitar Vendas e Caixa" }));
  await userEvent.click(screen.getByRole("button", { name: "Revisar alterações" }));
  await userEvent.click(screen.getByRole("button", { name: "Confirmar alterações" }));
  await screen.findByText("Versão 2");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Revisar alterações" }).disabled).toBe(true);
  expect(requisitar.mock.calls.filter(([, opcoes]) => opcoes?.method === "PATCH")).toHaveLength(1);
  await userEvent.click(screen.getByRole("switch", { name: "Habilitar Vendas e Caixa" }));
  await userEvent.click(screen.getByRole("button", { name: "Revisar alterações" }));
  expect(screen.getByRole("dialog", { name: "Confirmar alterações dos módulos" })).toBeTruthy();
});

it("cobra uma nova consulta após falha e não monta controles durante carregamento", async () => {
  const inicial = Promise.withResolvers<Response>();
  const requisitar = vi.fn().mockReturnValueOnce(inicial.promise).mockResolvedValue(Response.json(config));
  vi.stubGlobal("fetch", requisitar);
  abrir();
  expect(screen.getByRole("status", { name: "Carregando módulos da empresa…" })).toBeTruthy();
  expect(screen.queryByRole("switch")).toBeNull();
  inicial.resolve(Response.json({ message: "Configuração indisponível" }, { status: 503 }));
  await screen.findByText("Configuração indisponível");
  await userEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  await waitFor(() => expect(screen.getAllByRole("switch")).toHaveLength(4));
});
