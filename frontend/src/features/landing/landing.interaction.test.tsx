import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { FlowDemo } from "./components/flow-demo";
import { InterestDialog } from "./components/interest-dialog";
import { LandingPage } from "./landing-page";
import { LandingHeader } from "./components/landing-header";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test("acesso Entrar permanece no cabeçalho fora do menu recolhido", async () => {
  const user = userEvent.setup();
  render(<LandingHeader />);
  const header = within(screen.getByRole("banner"));
  const login = header.getByRole("link", { name: "Entrar" });
  expect(login.getAttribute("href")).toBe("/login");
  expect(login.closest("nav")).toBeNull();
  const toggle = header.getByRole("button", { name: "Menu de navegação" });
  expect(toggle.closest("details")?.open).toBe(false);
  await user.click(toggle);
  expect(toggle.closest("details")?.open).toBe(true);
  await user.click(within(screen.getByRole("navigation", { name: "Navegação mobile" })).getByRole("link", { name: "Recursos" }));
  expect(toggle.closest("details")?.open).toBe(false);
  expect(header.getByRole("link", { name: "Entrar" })).toBe(login);
});

test("fluxos alternam por teclado e mantêm o painel associado à aba ativa", async () => {
  const user = userEvent.setup();
  render(<FlowDemo />);
  const sale = screen.getByRole("tab", { name: /Uma venda acontece/ });
  const repair = screen.getByRole("tab", { name: /Um reparo começa/ });
  sale.focus();
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(repair);
  expect(repair.getAttribute("aria-selected")).toBe("true");
  expect(sale.getAttribute("tabindex")).toBe("-1");
  const panel = screen.getByRole("tabpanel");
  expect(panel.getAttribute("aria-labelledby")).toBe(repair.id);
  expect(panel.textContent).toContain("Do aparelho recebido à entrega com garantia.");
  await user.keyboard("{End}");
  const branches = screen.getByRole("tab", { name: /Sua operação expande/ });
  expect(document.activeElement).toBe(branches);
  expect(panel.textContent).toContain("Cada unidade no seu contexto. Gestão em conjunto.");
  await user.keyboard("{Home}");
  expect(document.activeElement).toBe(sale);
  expect(panel.textContent).toContain("Da escolha do produto até o fechamento do caixa.");
});

test("clique em cada opção troca título, etapas, contador e estado selecionado", async () => {
  const user = userEvent.setup();
  render(<FlowDemo />);
  const tabs = screen.getAllByRole("tab");
  const panel = screen.getByRole("tabpanel");
  const titles = [
    "Da escolha do produto até o fechamento do caixa.",
    "Do aparelho recebido à entrega com garantia.",
    "Cada unidade no seu contexto. Gestão em conjunto.",
  ];
  const steps = ["Produto, Reserva, Venda, Caixa", "Entrada, Orçamento, Autorização, Reparo", "Empresa, Filial, Operação, Visão geral"];

  for (const index of [1, 2, 0]) {
    await user.click(tabs[index]);
    expect(tabs[index].getAttribute("aria-selected")).toBe("true");
    expect(tabs.filter((tab) => tab.getAttribute("aria-selected") === "true")).toHaveLength(1);
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[index].id);
    expect(panel.textContent).toContain(titles[index]);
    expect(panel.querySelector(".flow-route")?.getAttribute("aria-label")).toContain(steps[index]);
    expect(panel.textContent).toContain(`0${index + 1} / 03`);
  }
});

test("FAQ mantém perguntas objetivas e expande a resposta selecionada", async () => {
  const user = userEvent.setup();
  render(<LandingPage />);
  const question = screen.getByText("Como o Korus ajuda a organizar o estoque?");
  const item = question.closest("details");
  expect(item?.open).toBe(false);
  await user.click(question);
  expect(item?.open).toBe(true);
  expect(item?.textContent).toContain("Entradas, saídas, saldos e histórico de movimentações");
  expect(screen.queryByText("O Korus já está disponível?")).toBeNull();
  const contact = screen.getByText("Como posso conhecer melhor o Korus?").closest("details");
  await user.click(screen.getByText("Como posso conhecer melhor o Korus?"));
  const whatsapp = contact?.querySelector("a");
  expect(whatsapp?.href).toContain("https://wa.me/5519920036598?text=");
  expect(whatsapp?.target).toBe("_blank");
});

test("landing aplica a identidade oficial e preserva o caráter demonstrativo do mockup", () => {
  const { container } = render(<LandingPage />);
  const officialWordmarks = screen.getAllByRole("img", { name: "Korus" });
  expect(officialWordmarks).toHaveLength(2);
  expect(officialWordmarks.every((logo) => logo.getAttribute("src")?.includes("korus-extenso.svg"))).toBe(true);
  expect(container.querySelectorAll('img[src*="logo-korus.svg"]')).toHaveLength(2);
  expect(container.querySelectorAll(".side-line svg")).toHaveLength(6);
  expect(container.querySelectorAll(".strip .dot")).toHaveLength(14);
  expect(container.querySelector(".custom-logo")?.getAttribute("aria-hidden")).toBe("true");
  expect(container.textContent).not.toContain("INTERFACE DE EXEMPLO");
  expect(container.textContent).not.toContain("Exemplo visual com dados fictícios.");
  expect(container.textContent).not.toContain("✳");
  expect(container.textContent).toContain("Seu negócio merece uma experiência com a sua identidade.");
  expect(container.textContent).toContain("uma experiência mais profissional e consistente para sua equipe e seus clientes");
  expect(screen.getByRole("img", { name: /Exemplo visual da interface Korus, com dados fictícios/ })).toBeTruthy();
});

test("contato abre WhatsApp com número e campos codificados, sem envio silencioso", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  const user = userEvent.setup();
  render(<InterestDialog />);
  const opener = screen.getByRole("button", { name: /Quero conhecer o Korus/ });
  opener.focus();
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("dialog", { name: "Vamos conversar sobre sua operação?" })).toBeTruthy();
  await user.type(screen.getByRole("textbox", { name: "SEU NOME" }), "Ana Maria");
  await user.type(screen.getByRole("textbox", { name: "NOME DA LOJA / EMPRESA" }), "Oficina & Cia");
  await user.type(screen.getByRole("textbox", { name: /MENSAGEM/ }), "Reparo de telas & acessórios");
  await user.click(screen.getByRole("button", { name: /Conversar pelo WhatsApp/ }));
  const message = "Olá! Tenho interesse em conhecer o Korus.\n\nNome: Ana Maria\nEmpresa: Oficina & Cia\nMensagem: Reparo de telas & acessórios";
  expect(open).toHaveBeenCalledWith(`https://wa.me/5519920036598?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  expect(request).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test("contato exige nome e empresa válidos antes de abrir o WhatsApp", async () => {
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  const user = userEvent.setup();
  render(<InterestDialog />);
  await user.click(screen.getByRole("button", { name: /Quero conhecer o Korus/ }));
  await user.type(screen.getByRole("textbox", { name: "SEU NOME" }), "   ");
  await user.type(screen.getByRole("textbox", { name: "NOME DA LOJA / EMPRESA" }), "Loja Exemplo");
  await user.click(screen.getByRole("button", { name: /Conversar pelo WhatsApp/ }));
  expect(screen.getByRole("alert").textContent).toContain("Informe seu nome");
  expect(screen.getByRole("textbox", { name: "SEU NOME" }).getAttribute("aria-invalid")).toBe("true");
  expect(open).not.toHaveBeenCalled();
});

test("menu nativo fecha por Escape e devolve foco ao acionador", async () => {
  const user = userEvent.setup();
  render(<LandingHeader />);
  const toggle = screen.getByRole("button", { name: "Menu de navegação" });
  await user.click(toggle);
  expect(toggle.closest("details")?.open).toBe(true);
  expect(screen.getByRole("navigation", { name: "Navegação mobile" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(toggle.closest("details")?.open).toBe(false);
  expect(document.activeElement).toBe(toggle);
});

test("contato flutuante e contato no menu preservam o destino comercial", async () => {
  const user = userEvent.setup();
  const { container } = render(<LandingHeader />);
  const floating = container.querySelector(".floating-contact");
  expect(floating?.textContent).toContain("Conhecer o Korus");
  expect(floating?.getAttribute("href")).toContain("https://wa.me/5519920036598?text=");
  expect(floating?.getAttribute("target")).toBe("_blank");
  expect(floating?.getAttribute("rel")).toContain("noopener");
  await user.click(screen.getByRole("button", { name: "Menu de navegação" }));
  const contact = within(screen.getByRole("navigation", { name: "Navegação mobile" })).getByRole("link", { name: "Conhecer o Korus" });
  expect(contact.getAttribute("href")).toBe(floating?.getAttribute("href"));
});
