import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Fragment } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "./table";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("mobile apresenta registros e ações como cards dentro do mesmo contêiner dos filtros", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const edit = vi.fn();
  render(<section aria-label="Cadastro"><label>Pesquisar<input /></label>
    <Table><TableCaption>Produtos</TableCaption><TableHeader><TableRow>
      <TableHead>Nome</TableHead>{false && <TableHead>Filial</TableHead>}<TableHead mobileRole="actions">Ações</TableHead>
    </TableRow></TableHeader><TableBody><Fragment><TableRow>
      <TableCell>Cabo USB</TableCell><TableCell><button id="edit-product" onClick={edit}>Editar Cabo USB</button><button disabled>Excluir</button></TableCell>
    </TableRow></Fragment></TableBody></Table>
  </section>);
  expect(screen.queryByRole("table")).toBeNull();
  const cards = screen.getByRole("list", { name: "Produtos" });
  expect(cards.closest("section")).toBe(screen.getByRole("region", { name: "Cadastro" }));
  expect(within(cards).getByText("Nome").tagName).toBe("DT");
  expect(within(cards).getByRole("heading", { name: "Cabo USB" }).closest("dd")).toBeTruthy();
  expect(document.querySelectorAll("#edit-product")).toHaveLength(1);
  await userEvent.setup().click(within(cards).getByRole("button", { name: "Editar Cabo USB" }));
  expect(edit).toHaveBeenCalledOnce();
  expect(within(cards).getByRole("button", { name: "Excluir" })).toHaveProperty("disabled", true);
});

test("ficha prioriza a identidade, agrupa campos em pares e mantém ações ao final", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  render(<Table aria-label="Movimentações"><TableHeader><TableRow>
    <TableHead>Data</TableHead><TableHead mobileRole="actions">Ações</TableHead>
    <TableHead mobileRole="title">Produto</TableHead><TableHead mobileFullWidth>Observação</TableHead>
  </TableRow></TableHeader><TableBody><TableRow>
    <TableCell>17/11/2026</TableCell><TableCell><button>Detalhes</button></TableCell>
    <TableCell>Cabo USB</TableCell><TableCell>{"Observação extensa ".repeat(20)}</TableCell>
  </TableRow></TableBody></Table>);
  const item = screen.getByRole("listitem");
  const fields = item.querySelectorAll("[data-record-field]");
  expect(fields[0].getAttribute("data-record-field")).toBe("title");
  expect(fields[0].textContent).toContain("Cabo USB");
  expect(fields[1].classList.contains("col-span-2")).toBe(false);
  expect(fields[2].classList.contains("col-span-2")).toBe(true);
  expect(fields[3].getAttribute("data-record-field")).toBe("actions");
  expect(fields[3].classList.contains("col-span-2")).toBe(true);
  expect(within(item).getByRole("button", { name: "Detalhes" })).toBeTruthy();
});

test("coluna textual Ação continua sendo dado e metadados mobile não vazam para o desktop", () => {
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("matchMedia", () => media);
  const view = render(<Table><TableHeader><TableRow><TableHead mobileRole="title">Linha</TableHead>
    <TableHead mobileFullWidth>Ação</TableHead></TableRow></TableHeader>
    <TableBody><TableRow><TableCell>1</TableCell><TableCell>Criar</TableCell></TableRow></TableBody></Table>);
  expect(view.container.querySelector('[data-record-field="actions"]')).toBeNull();
  expect(screen.getByText("Criar").closest("div")?.getAttribute("data-record-field")).toBe("value");
  act(() => { media.matches = false; media.dispatchEvent(new Event("change")); });
  const header = screen.getByRole("columnheader", { name: "Linha" });
  expect(header.hasAttribute("mobilerole")).toBe(false);
  expect(screen.getByRole("columnheader", { name: "Ação" }).hasAttribute("mobilefullwidth")).toBe(false);
});

test("troca entre cards e tabela sem duplicar controles e preserva a tabela semântica desktop", () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  render(<Table><TableHeader><TableRow><TableHead>Nome</TableHead></TableRow></TableHeader>
    <TableBody><TableRow><TableCell>Registro</TableCell></TableRow></TableBody></Table>);
  expect(screen.getByRole("table")).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Nome" }).getAttribute("scope")).toBe("col");
  act(() => { media.matches = true; media.dispatchEvent(new Event("change")); });
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByRole("list")).toBeTruthy();
  act(() => { media.matches = false; media.dispatchEvent(new Event("change")); });
  expect(screen.getByRole("table")).toBeTruthy();
  expect(screen.queryByRole("list")).toBeNull();
});
