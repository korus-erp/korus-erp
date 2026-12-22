import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { VendaComprovante } from "./venda-comprovante";
import type { DetalheVenda } from "../model/historico";

afterEach(cleanup);
test("comprovante identifica ausência de valor fiscal e só imprime após a marca carregar", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  const venda = { id: "venda", caixaId: "caixa", criadaEm: "2026-12-16T12:00:00Z", concluidaEm: "2026-12-16T12:00:00Z", estado: "DEVOLVIDA_PARCIAL", vendedor: { nome: "Ana" }, cliente: null,
    itens: [{ id: "item", nomeProduto: "Cabo histórico", quantidade: 2, precoUnitario: "49.90" }], subtotal: "99.80", comercial: { totalLiquido: "89.80", valorMonetario: "10.00", ajuste: { tipo: "DESCONTO" } },
    troco: "10.20", pagamentos: [{ id: "p", meio: "DINHEIRO", recebido: "100.00", liquido: "89.80", parcelas: null }], rateios: [{ itemId: "item", liquido: "89.80" }], posVenda: [],
  } as unknown as DetalheVenda;
  render(<VendaComprovante clientesHabilitados venda={venda} empresaNome="Loja real" filialNome="Centro" />);
  expect(screen.getByText("SEM VALOR FISCAL")).toBeTruthy();
  expect(screen.getByText("Loja real")).toBeTruthy();
  expect(screen.getByText("Cabo histórico")).toBeTruthy();
  expect(screen.getByText("Troco: R$ 10,20")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Imprimir" }).disabled).toBe(true);
  fireEvent.load(screen.getByRole("img", { name: "Korus" }));
  await userEvent.click(screen.getByRole("button", { name: "Imprimir" }));
  expect(print).toHaveBeenCalledOnce(); print.mockRestore();
});
