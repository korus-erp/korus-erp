import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PropostaScreen } from "./proposta-screen";
import { PropostaRequestError } from "../services/proposta-http";

const mocks = vi.hoisted(() => ({ consultarProposta: vi.fn(), consultarLogoProposta: vi.fn(), decidirProposta: vi.fn() }));
vi.mock("../services/proposta-http", async original => ({ ...await original<typeof import("../services/proposta-http")>(), ...mocks }));
const token = "a".repeat(43), id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const proposal = { propostaId: id, numeroVersao: 4, tipo: "ORCAMENTO", diagnostico: "Troca de tela", itens: [{ descricao: "Tela", quantidade: 1, valorUnitario: "299.90" }], valorTotal: "299.90", condicoes: "Prazo de 2 dias", condicoesGarantia: "90 dias", terceirizacoes: [{ id, escopo: "Serviço externo", prestadorAcordado: "Oficina A" }], expiraEm: "2026-11-18T12:00:00Z" };
const result = { decisaoId: id, numeroVersao: 4, situacao: "AUTORIZADA", repetido: false };
function open(fragment = `#token=${token}`) { window.history.replaceState({}, "", `/proposta-os${fragment}`); render(<PropostaScreen />); }
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });

test("leitura mostra somente proposta pública e exige confirmação para autorizar", async () => {
  mocks.consultarProposta.mockResolvedValue(proposal);
  mocks.decidirProposta.mockResolvedValue(result);
  open();
  expect(screen.getByRole("status").textContent).toContain("Carregando orçamento");
  await waitFor(() => expect(screen.getByRole("heading", { name: "Revise seu orçamento" })).toBeTruthy());
  expect(screen.getByText("Proposta · versão 4")).toBeTruthy();
  const logo = screen.getByRole("img", { name: "Korus" });
  expect(logo.getAttribute("src")).toContain("korus-extenso-preto.svg");
  expect(logo.className).toContain("sm:w-44");
  expect(window.location.hash).toBe("");
  expect(screen.getByText("Serviço externo")).toBeTruthy();
  expect(screen.getByText(/Prestador acordado: Oficina A/)).toBeTruthy();
  expect(screen.getByText("Valor total do orçamento").parentElement?.textContent).toContain("R$ 299,90");
  expect(screen.getByRole("heading", { name: "Condições do serviço" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Condições de garantia" })).toBeTruthy();
  expect(screen.queryByText(/CPF|\/app\/ordens-servico/)).toBeNull();
  expect(mocks.decidirProposta).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Autorizar orçamento" }));
  expect(screen.getByRole("dialog").textContent).toContain("versão 4");
  expect(mocks.decidirProposta).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar autorização" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Orçamento aprovado!" })).toBeTruthy());
  expect(screen.getByRole("status").textContent).toContain("Sua autorização foi registrada com sucesso.");
  expect(screen.getByRole("status").textContent).toContain("Versão 4 · Decisão registrada");
  expect(screen.getByRole("heading", { name: "Serviços autorizados" })).toBeTruthy();
  expect(screen.getByText("Valor total autorizado").parentElement?.textContent).toContain("R$ 299,90");
  expect(screen.getByRole("heading", { name: "E agora?" })).toBeTruthy();
  expect(mocks.decidirProposta).toHaveBeenCalledTimes(1);
  expect(mocks.decidirProposta.mock.calls[0][1]).toMatchObject({ numeroVersao: 4, tipo: "AUTORIZADA" });
  expect(mocks.decidirProposta.mock.calls[0][1].chaveIdempotencia).toMatch(/^[0-9a-f-]{36}$/);
  expect(screen.queryByRole("button", { name: "Autorizar orçamento" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Recusar orçamento" })).toBeNull();
});
test("recusa por teclado, Escape cancela, clique duplo não envia duas vezes", async () => {
  const user = userEvent.setup();
  mocks.consultarProposta.mockResolvedValue(proposal);
  let resolve!: (value: unknown) => void;
  mocks.decidirProposta.mockImplementation(() => new Promise(ok => { resolve = ok; }));
  open();
  await waitFor(() => expect(screen.getByRole("button", { name: "Recusar orçamento" })).toBeTruthy());
  await user.click(screen.getByRole("button", { name: "Recusar orçamento" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(mocks.decidirProposta).not.toHaveBeenCalled();
  await user.tab();
  await user.click(screen.getByRole("button", { name: "Recusar orçamento" }));
  const confirm = screen.getByRole("button", { name: "Confirmar recusa" });
  expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  await user.tab();
  expect(confirm).toBe(document.activeElement);
  await user.keyboard("{Enter}");
  fireEvent.click(confirm);
  expect(mocks.decidirProposta).toHaveBeenCalledTimes(1);
  expect(confirm.getAttribute("aria-busy")).toBe("true");
  expect(mocks.decidirProposta.mock.calls[0][1]).toMatchObject({ numeroVersao: 4, tipo: "RECUSADA" });
  resolve({ ...result, situacao: "RECUSADA_AGUARDANDO_RETIRADA" });
  await waitFor(() => expect(screen.getByRole("heading", { name: "Orçamento recusado" })).toBeTruthy());
  expect(screen.getByRole("status").textContent).toContain("Sua decisão de não autorizar este orçamento foi registrada.");
  expect(screen.queryByRole("button", { name: "Autorizar orçamento" })).toBeNull();
});
test("falha recuperável reenvia exatamente o mesmo comando e impede decisão oposta", async () => {
  mocks.consultarProposta.mockResolvedValue(proposal);
  mocks.decidirProposta.mockRejectedValueOnce(new PropostaRequestError("incerto")).mockResolvedValueOnce({ ...result, repetido: true });
  open();
  await waitFor(() => expect(screen.getByRole("button", { name: "Autorizar orçamento" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Autorizar orçamento" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar autorização" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Ainda não conseguimos confirmar sua decisão" })).toBeTruthy());
  expect(screen.queryByRole("heading", { name: "Orçamento aprovado!" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Recusar orçamento" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Verificar minha decisão" }));
  await waitFor(() => expect(mocks.decidirProposta).toHaveBeenCalledTimes(2));
  expect(mocks.decidirProposta.mock.calls[0][1]).toEqual(mocks.decidirProposta.mock.calls[1][1]);
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Orçamento aprovado!" })).toBeTruthy());
});
test("token ausente, link indisponível e conflito não permitem decisão", async () => {
  open("");
  await waitFor(() => expect(screen.getByRole("heading", { name: "Este link não está disponível" })).toBeTruthy());
  expect(mocks.consultarProposta).not.toHaveBeenCalled();
  cleanup();
  mocks.consultarProposta.mockRejectedValueOnce(new PropostaRequestError("indisponivel"));
  open();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Este link não está disponível" })).toBeTruthy());
  expect(mocks.decidirProposta).not.toHaveBeenCalled();
  cleanup();
  mocks.consultarProposta.mockResolvedValueOnce(proposal);
  mocks.decidirProposta.mockRejectedValueOnce(new PropostaRequestError("conflito"));
  open();
  await waitFor(() => expect(screen.getByRole("button", { name: "Autorizar orçamento" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Autorizar orçamento" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar autorização" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Esta decisão não pôde ser concluída" })).toBeTruthy());
  expect(screen.queryByRole("button", { name: "Recusar orçamento" })).toBeNull();
});
test("mostra quantidade, valor unitário, valor calculado e omite condições ausentes", async () => {
  mocks.consultarProposta.mockResolvedValue({ ...proposal, itens: [{ descricao: "Troca de tela", quantidade: 2, valorUnitario: "299.90" }], valorTotal: "599.80", condicoes: null, condicoesGarantia: null, terceirizacoes: [] });
  open();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Serviços e valores" })).toBeTruthy());
  const item = screen.getByRole("listitem");
  expect(item.textContent).toContain("Troca de tela");
  expect(item.textContent).toContain("Quantidade2");
  expect(item.textContent).toContain("Valor unitárioR$ 299,90");
  expect(item.textContent).toContain("Valor do itemR$ 599,80");
  expect(screen.getByText("Valor total do orçamento").parentElement?.textContent).toContain("R$ 599,80");
  expect(screen.queryByRole("heading", { name: "Condições da proposta" })).toBeNull();
});
test("falha de comunicação apresenta recuperação sem concluir decisão", async () => {
  mocks.consultarProposta.mockRejectedValueOnce(new PropostaRequestError("incerto")).mockResolvedValueOnce(proposal);
  open();
  await waitFor(() => expect(screen.getByRole("heading", { name: "Não foi possível carregar o orçamento" })).toBeTruthy());
  expect(screen.queryByRole("button", { name: "Autorizar orçamento" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Revise seu orçamento" })).toBeTruthy());
  expect(mocks.decidirProposta).not.toHaveBeenCalled();
});


test.each([false, true])("aplica a marca publicada ou Korus conforme a disponibilidade do logo (logo indisponível: %s)", async (indisponivel) => {
  mocks.consultarProposta.mockResolvedValue({ ...proposal, temaPublicado: {
    versao: 7, temLogo: true, temFavicon: false,
    tema: { nome: "Loja Azul", primaria: "#8FDAFE", secundaria: "#112244", cabecalho: "SECUNDARIA", cantos: "RETOS" },
    tokens: { primariaForte: "#6999BE", textoPrimario: "#000000", fundoCabecalho: "#112244", textoCabecalho: "#FFFFFF" },
  } });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:logo-publicado"; }
    static revokeObjectURL() {}
  });
  mocks.consultarLogoProposta.mockResolvedValue(indisponivel ? null : new Blob([], { type: "image/png" }));
  open();
  const logo = await screen.findByRole("img", { name: indisponivel ? "Korus" : "Loja Azul" });
  expect(mocks.consultarLogoProposta).toHaveBeenCalledWith(token, 7, expect.any(AbortSignal));
  const estilo = screen.getByRole("main").style;
  expect(logo.getAttribute("src")).toBe(indisponivel ? "/assets/brand/korus-extenso-preto.svg" : "blob:logo-publicado");
  expect(estilo.getPropertyValue("--brand-primary")).toBe(indisponivel ? "var(--korus-green-500)" : "#8FDAFE");
  expect(estilo.getPropertyValue("--brand-header")).toBe(indisponivel ? "" : "#112244");
  expect(estilo.getPropertyValue("--brand-radius-control")).toBe(indisponivel ? "0.75rem" : "0");
  expect(screen.getByRole("button", { name: "Autorizar orçamento" })).toBeTruthy();
  if (!indisponivel) {
    fireEvent.error(logo);
    expect(await screen.findByRole("img", { name: "Korus" })).toBeTruthy();
    expect(screen.queryByText("Loja Azul")).toBeNull();
  }
});
