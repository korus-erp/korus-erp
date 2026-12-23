import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { korusBrand } from "@/config/brand";
import { MarcaEmpresaProvider } from "@/features/empresa/white-label/components/marca-empresa";
import { VendaComprovante } from "./venda-comprovante";
import type { DetalheVenda } from "../model/historico";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const venda = { id: "venda", caixaId: "caixa", criadaEm: "2026-12-16T12:00:00Z", concluidaEm: "2026-12-16T12:00:00Z", estado: "DEVOLVIDA_PARCIAL", vendedor: { nome: "Ana" }, cliente: null,
    itens: [{ id: "item", nomeProduto: "Cabo histórico", quantidade: 2, precoUnitario: "49.90" }], subtotal: "99.80", comercial: { totalLiquido: "89.80", valorMonetario: "10.00", ajuste: { tipo: "DESCONTO" } },
    troco: "10.20", pagamentos: [{ id: "p", meio: "DINHEIRO", recebido: "100.00", liquido: "89.80", parcelas: null }], rateios: [{ itemId: "item", liquido: "89.80" }], posVenda: [],
  } as unknown as DetalheVenda;
test("comprovante identifica ausência de valor fiscal e só imprime após a marca carregar", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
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


test("atualiza a publicação a cada impressão com o comprovante aberto e preserva os itens históricos", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const resposta = (versao: number, nome: string, empresaAtual = empresa) => Response.json({ empresa: empresaAtual, publicacao: {
    versao, temLogo: true, temFavicon: false,
    tema: { nome, primaria: "#42D674", secundaria: "#0F172A", cabecalho: "PADRAO", cantos: "RETOS" },
    tokens: { primariaForte: "#339D5E", textoPrimario: "#000000", fundoCabecalho: "#FFFFFF", textoCabecalho: "#000000" },
  } });
  const buscar = vi.fn().mockResolvedValueOnce(resposta(7, "Loja versão 7"))
    .mockResolvedValueOnce(resposta(8, "Loja versão 8"))
    .mockResolvedValueOnce(resposta(8, "Outra empresa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"));
  vi.stubGlobal("fetch", buscar);
  render(<MarcaEmpresaProvider marca={korusBrand} empresaId={empresa}>
    <Dialog open><DialogContent>
      <DialogTitle>Comprovante</DialogTitle><DialogDescription>Documento da venda</DialogDescription>
      <VendaComprovante modal clientesHabilitados venda={venda} empresaNome="Loja real" filialNome="Centro" />
    </DialogContent></Dialog>
  </MarcaEmpresaProvider>);
  const botao = () => screen.getByRole<HTMLButtonElement>("button", { name: "Imprimir" });
  const inicial = await screen.findByRole("img", { name: "Loja versão 7" });
  expect(inicial.getAttribute("src")).toContain("versao=7");
  fireEvent.load(inicial);
  await userEvent.click(botao());
  const atual = await screen.findByRole("img", { name: "Loja versão 8" });
  expect(atual.getAttribute("src")).toContain("versao=8");
  expect(print).not.toHaveBeenCalled();
  expect(screen.getByText("Cabo histórico")).toBeTruthy();
  fireEvent.error(atual);
  expect(screen.queryByText("Loja versão 8")).toBeNull();
  fireEvent.load(screen.getByRole("img", { name: "Korus" }));
  await waitFor(() => expect(print).toHaveBeenCalledOnce());
  await userEvent.click(botao());
  await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("Outra empresa")).toBeNull();
});

test("comprovante exibe a fotografia mascarada sem depender do módulo Clientes", () => {
  const venda = {
    id: "venda", caixaId: "caixa", concluidaEm: "2026-12-16T12:00:00Z",
    estado: "CONCLUIDA", vendedor: { nome: "Vendedora" }, cliente: null, itens: [],
    subtotal: "0.00", pagamentos: [], rateios: [],
    identificacaoComprovante: { nome: "Ana", documento: "***.***.***-25", origem: "CONCLUSAO" },
  } as unknown as DetalheVenda;
  render(<VendaComprovante clientesHabilitados={false} venda={venda} empresaNome="Loja teste" filialNome="Centro" />);
  expect(screen.getByText("Cliente: Ana")).toBeTruthy();
  expect(screen.getByText("Documento: ***.***.***-25")).toBeTruthy();
});
