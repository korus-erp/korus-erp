import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { WhiteLabelScreen } from "./white-label-screen";

const rascunho = {
  nome: "Loja Central", primaria: "#22C55E", secundaria: "#0F172A",
  cabecalho: "PADRAO", cantos: "PADRAO",
};
const empresaId = "a1b4ff10-65af-40ca-b167-8dca2efffb15";
const inicial = { habilitado: true, revisao: 1, rascunho, temLogo: false, temFavicon: false, publicada: null };
const tokens = { primariaForte: "#1C914D", textoPrimario: "#000000", fundoCabecalho: "#FFFFFF", textoCabecalho: "#000000" };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("salva o rascunho, interage com a prévia e publica somente a revisão confirmada", async () => {
  const usuario = userEvent.setup();
  const temaEditado = { ...rascunho, nome: "Nova marca" };
  const editado = { ...inicial, revisao: 2, rascunho: temaEditado };
  const publicado = { ...editado, revisao: 3, publicada: { versao: 3, tema: temaEditado, temLogo: false, temFavicon: false } };
  const respostaPublicacao = Promise.withResolvers<Response>();
  const requisitar = vi.fn(async (url: string, opcoes?: RequestInit) => {
    if (opcoes?.method === "PATCH") return Response.json(editado);
    if (opcoes?.method === "POST") return respostaPublicacao.promise;
    if (url.endsWith("/preview")) return Response.json({
      revisao: 2, tema: temaEditado, contrasteValido: true, temLogo: false, temFavicon: false, tokens,
    });
    return Response.json(inicial);
  });
  vi.stubGlobal("fetch", requisitar);
  render(<WhiteLabelScreen empresaId={empresaId} />);

  const nome = await screen.findByRole("textbox", { name: "Nome de exibição" });
  fireEvent.change(nome, { target: { value: temaEditado.nome } });
  await usuario.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  await screen.findByText("Rascunho salvo.");
  expect(requisitar).toHaveBeenCalledWith(expect.stringContaining("/rascunho"), expect.objectContaining({
    method: "PATCH", body: JSON.stringify({ ...temaEditado, revisao: 1 }),
  }));

  await usuario.click(screen.getByRole("button", { name: "Abrir prévia" }));
  await screen.findByRole("heading", { name: "Prévia do rascunho" });
  await usuario.click(screen.getByRole("button", { name: "Início" }));
  expect(screen.getByRole("heading", { name: "Página inicial" })).toBeTruthy();
  await usuario.click(screen.getByRole("button", { name: "Formulário" }));
  const exemplo = screen.getByRole("textbox", { name: "Campo de exemplo" });
  expect(getComputedStyle(exemplo).borderTopColor).toBe("rgb(28, 145, 77)");
  await usuario.tab();
  expect(document.activeElement).toBe(exemplo);
  await usuario.click(screen.getByRole("button", { name: "Ação de exemplo" }));
  expect(requisitar.mock.calls.some(([, opcoes]) => opcoes?.method === "POST")).toBe(false);

  const publicar = screen.getByRole("button", { name: "Publicar tema" });
  await usuario.click(publicar);
  expect(requisitar.mock.calls.some(([, opcoes]) => opcoes?.method === "POST")).toBe(false);
  await usuario.click(await screen.findByRole("button", { name: "Confirmar publicação" }));
  expect(requisitar).toHaveBeenCalledWith(expect.stringContaining("/publicar"), expect.objectContaining({
    method: "POST", body: JSON.stringify({ revisao: 2 }),
  }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  respostaPublicacao.resolve(Response.json(publicado));
  await screen.findByText("Tema publicado.");
  await waitFor(() => expect(document.activeElement).toBe(publicar));
});

it("associa o erro de nome ao campo e mantém o valor para correção", async () => {
  const requisitar = vi.fn(async () => Response.json(inicial));
  vi.stubGlobal("fetch", requisitar);
  render(<WhiteLabelScreen empresaId={empresaId} />);

  const nome = await screen.findByRole<HTMLInputElement>("textbox", { name: "Nome de exibição" });
  fireEvent.change(nome, { target: { value: "  " } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  const erro = screen.getByRole("alert");
  expect(erro.textContent).toBe("Informe um nome de exibição de 1 a 80 caracteres.");
  expect(nome.getAttribute("aria-describedby")).toBe(erro.id);
  expect(nome.getAttribute("aria-invalid")).toBe("true");
  expect(nome.value).toBe("  ");
  expect(document.activeElement).toBe(nome);
  expect(requisitar).toHaveBeenCalledTimes(1);
});

it("mantém o campo e a navegação legíveis na prévia de uma paleta reprovada", async () => {
  const tema = { ...rascunho, primaria: "#FFFFFF", secundaria: "#FFFFFF", cabecalho: "SECUNDARIA" };
  vi.stubGlobal("fetch", async (url: string) => Response.json(url.endsWith("/preview") ? {
    ...inicial, tema, contrasteValido: false,
    tokens: { primariaForte: "#B7B9BF", textoPrimario: "#000000", fundoCabecalho: "#FFFFFF", textoCabecalho: "#000000" },
  } : { ...inicial, rascunho: tema }));
  render(<WhiteLabelScreen empresaId={empresaId} />);

  fireEvent.click(await screen.findByRole("button", { name: "Abrir prévia" }));
  const campo = await screen.findByRole("textbox", { name: "Campo de exemplo" });
  const navegacao = screen.getByRole("navigation", { name: "Navegação da prévia" });
  expect(getComputedStyle(campo).borderTopColor).toBe("rgb(15, 23, 42)");
  expect(navegacao.closest<HTMLElement>("[style]")?.style.getPropertyValue("--wl-foco-cabecalho")).toBe("#000000");
  expect(screen.getByRole("alert").textContent).toContain("precisa de ajustes de contraste");
});
