import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PdvAprovacoes } from "./pdv-aprovacoes";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
test("fila usa paginação real e exige justificativa na confirmação da rejeição", async () => {
  const decisoes: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init?: RequestInit) => {
    if (init?.method === "POST") {
      decisoes.push(JSON.parse(String(init.body)));
      return Response.json({ repetida: false });
    }
    return Response.json({ total: 1, pagina: 1, limite: 10, itens: [{
      id: "aprovacao", vendaId: "venda", versaoAtual: 4, solicitadaEm: "2026-12-16T12:00:00Z",
      estado: "PENDENTE", justificativa: "Condição negociada", justificativaDecisao: null,
      fotografia: { ajuste: { tipo: "DESCONTO" }, subtotal: "100.00", valorMonetario: "15.00", totalLiquido: "85.00", limite: "10.00" },
    }] });
  }));
  const usuario = userEvent.setup();
  render(<PdvAprovacoes filialId="filial" onClose={vi.fn()} />);
  expect(screen.getByLabelText("Estado").className).toContain("pr-10");
  await usuario.click(await screen.findByRole("button", { name: "Ver solicitação" }));
  await usuario.click(screen.getByRole("button", { name: "Rejeitar" }));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Confirmar rejeição" }).disabled).toBe(true);
  await usuario.type(screen.getByLabelText("Justificativa da rejeição (obrigatória)"), "Condição indisponível");
  await usuario.click(screen.getByRole("button", { name: "Confirmar rejeição" }));
  expect(await screen.findByRole("button", { name: "Ver solicitação" })).toBeTruthy();
  expect(decisoes).toEqual([{ decisao: "REJEITAR", justificativa: "Condição indisponível", versaoEsperada: 4, chaveIdempotencia: expect.any(String) }]);
});

test("B05 identifica o acréscimo por divergência e só aprova após confirmação", async () => {
  const decisoes: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init?: RequestInit) => {
    if (init?.method === "POST") decisoes.push(JSON.parse(String(init.body)));
    return Response.json({ total: 1, itens: [{
      id: "pedido", vendaId: "venda", versaoAtual: 4, solicitadaEm: "2026-12-16T12:00:00Z",
      estado: "PENDENTE", justificativa: "Condição negociada",
      fotografia: { subtotal: "100.00", valorMonetario: "2.00", totalLiquido: "102.00", limite: "10.00",
        divergenciaPrecoOrcamento: true, ajuste: { tipo: "ACRESCIMO" } },
    }] });
  }));
  const usuario = userEvent.setup();
  render(<PdvAprovacoes filialId="filial" onClose={vi.fn()} />);
  await usuario.click(await screen.findByRole("button", { name: "Ver solicitação" }));
  expect(screen.getByText("Acréscimo")).toBeTruthy();
  expect(screen.getByText(/preço do orçamento diferia do catálogo na conversão/i)).toBeTruthy();
  await usuario.click(screen.getByRole("button", { name: "Aprovar" }));
  expect(decisoes).toHaveLength(0);
  await usuario.click(screen.getByRole("button", { name: "Confirmar aprovação" }));
  expect(decisoes).toMatchObject([{ decisao: "APROVAR", versaoEsperada: 4 }]);
});
