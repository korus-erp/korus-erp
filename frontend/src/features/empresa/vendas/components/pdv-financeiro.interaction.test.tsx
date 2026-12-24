import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PdvFinanceiro } from "./pdv-financeiro";
import type { VendaDetalhe } from "../services/pdv-http";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const venda: VendaDetalhe = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", caixaId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  estado: "EM_ANDAMENTO", versao: 2, expiraEm: new Date(Date.now() + 900000).toISOString(),
  cliente: null, subtotal: "100.00",
  itens: [{ id: "item", produtoId: "produto", localId: "local", nomeProduto: "Carregador",
    quantidade: 1, precoUnitario: "100.00", controleEstoque: "QUANTIDADE", unidadesIds: [], reservas: [{ estado: "ATIVA" }] }],
  comercial: { subtotal: "100.00", totalLiquido: "100.00", valorMonetario: "0.00", ajuste: null,
    exigeAprovacao: false, elegivelComercialmente: true, estadoAprovacao: "SEM_SOLICITACAO", aprovacaoId: null, limite: "10.00" },
};

test("montagem mantém o ajuste original e o fechamento compacto da variante C", async () => {
  const usuario = userEvent.setup();
  render(<PdvFinanceiro clientesHabilitados venda={venda} filialId="filial" vendedor="Ana" checkout={false} onCheckout={vi.fn()}
    onVenda={vi.fn()} onNovo={vi.fn()} onProtegido={vi.fn()} bloqueado={false} />);
  expect(screen.getByRole("heading", { name: "Ajuste comercial" })).toBeTruthy();
  expect(screen.getByText("Uma condição para toda a venda")).toBeTruthy();
  expect(screen.getByText("Sem desconto ou acréscimo.")).toBeTruthy();
  expect(screen.getByText("Fechamento da venda")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Resumo financeiro" })).toBeNull();
  expect(screen.queryByText("Subtotal dos produtos")).toBeNull();
  expect(screen.queryByRole("button", { name: "Atualizar situação" })).toBeNull();
  const botao = screen.getByRole("button", { name: "Aplicar ajuste" });
  expect(botao.querySelector("svg")).toBeTruthy();
  await usuario.click(botao);
  expect(await screen.findByRole("dialog", { name: "Ajuste comercial da venda" })).toBeTruthy();
});

test("conclui sem cliente com PIX e dinheiro, preservando o comando após resposta perdida", async () => {
  const comandos: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init: RequestInit) => {
    comandos.push(JSON.parse(String(init.body)));
    if (comandos.length === 1) throw new TypeError("Falha de rede");
    return Response.json({ venda: { ...venda, estado: "CONCLUIDA" }, carrinho: {
      comercial: venda.comercial, dinheiroRecebido: "50.00", troco: "10.00",
    }, repetida: true });
  }));
  const usuario = userEvent.setup();
  render(<PdvFinanceiro clientesHabilitados venda={venda} filialId="filial" vendedor="Ana" checkout onCheckout={vi.fn()}
    onVenda={vi.fn()} onNovo={vi.fn()} onProtegido={vi.fn()} bloqueado={false} />);
  await usuario.type(screen.getByLabelText("Valor do lançamento"), "60");
  await usuario.click(screen.getByLabelText("Confirmo o recebimento realizado externamente"));
  await usuario.click(screen.getByRole("button", { name: "Incluir recebimento" }));
  await usuario.click(screen.getByRole("button", { name: /^Dinheiro$/ }));
  await usuario.type(screen.getByLabelText("Valor recebido"), "50");
  await usuario.click(screen.getByRole("button", { name: "Incluir recebimento" }));
  await usuario.click(screen.getByRole("button", { name: /Revisar e concluir/ }));
  await usuario.click(await screen.findByRole("button", { name: "Confirmar venda" }));
  await usuario.click(await screen.findByRole("button", { name: "Confirmar resultado da operação" }));
  expect(await screen.findByRole("heading", { name: "Venda concluída" })).toBeTruthy();
  expect(comandos).toHaveLength(2);
  expect(comandos[1]).toEqual(comandos[0]);
  expect(comandos[0]).toMatchObject({ versaoEsperada: 2, pagamentos: [
    { meio: "PIX", valor: "60.00", confirmadoManualmente: true }, { meio: "DINHEIRO", valorRecebido: "50.00" },
  ] });
  expect(screen.getByText("Troco confirmado").nextElementSibling?.textContent).toMatch(/10,00/);
});

test("B05 explica por que o desconto no limite exige decisão e pede justificativa", async () => {
  const comercial = { ...venda.comercial!, totalLiquido: "90.00", valorMonetario: "10.00",
    divergenciaPrecoOrcamento: true, exigeAprovacao: true, elegivelComercialmente: false,
    ajuste: { tipo: "DESCONTO", modalidade: "PERCENTUAL", valor: "10.00" } as const };
  render(<PdvFinanceiro clientesHabilitados venda={{ ...venda, comercial }} filialId="filial" vendedor="Ana" checkout={false}
    onCheckout={vi.fn()} onVenda={vi.fn()} onNovo={vi.fn()} onProtegido={vi.fn()} bloqueado={false} />);
  expect(screen.getByText(/preço do orçamento diferia do catálogo na conversão/i)).toBeTruthy();
  expect(screen.queryByText(/excede o limite/)).toBeNull();
  const solicitar = screen.getByRole<HTMLButtonElement>("button", { name: "Solicitar aprovação" });
  expect(solicitar.disabled).toBe(true);
  await userEvent.setup().type(screen.getByLabelText("Justificativa da solicitação"), "Oferta");
  expect(solicitar.disabled).toBe(false);
});
