import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { RecordActions } from "./record-actions";

afterEach(cleanup);

test("oferece a única consulta diretamente como link", () => {
  render(<RecordActions record="Cabo USB" actions={[
    false,
    { label: "Ver detalhes", href: "/produtos/cabo" },
  ]} />);

  expect(screen.getByRole("link", { name: "Ver detalhes" }).getAttribute("href")).toBe("/produtos/cabo");
  expect(screen.queryByRole("button")).toBeNull();
});

test("aplica a mesma apresentação à ação direta de navegação e de comando", () => {
  render(<>
    <RecordActions record="Cabo USB" actions={[{ label: "Ver detalhes", href: "/produtos/cabo" }]} />
    <RecordActions record="Carregador" actions={[{ label: "Editar", onAction: vi.fn() }]} />
  </>);

  const navegar = screen.getByRole("link", { name: "Ver detalhes" });
  const editar = screen.getByRole("button", { name: "Editar" });
  expect(navegar.className).toBe(editar.className);
  expect(navegar.getAttribute("href")).toBe("/produtos/cabo");
});

test("mantém a ação principal direta, opera o menu pelo teclado e devolve o foco com Escape", async () => {
  const user = userEvent.setup();
  const editar = vi.fn();
  const excluir = vi.fn();
  render(<RecordActions record="Cabo USB" actions={[
    { label: "Editar", onAction: editar },
    { label: "Consultar", href: "/produtos/cabo" },
    { label: "Excluir", onAction: excluir, destructive: true },
  ]} />);

  await user.tab();
  const editarButton = screen.getByRole("button", { name: "Editar" });
  expect(document.activeElement).toBe(editarButton);
  await user.keyboard("{Enter}");
  expect(editar).toHaveBeenCalledWith(editarButton);
  expect(screen.queryByRole("menuitem")).toBeNull();

  await user.tab();
  const trigger = screen.getByRole("button", { name: "Mais ações para Cabo USB" });
  expect(document.activeElement).toBe(trigger);
  await user.keyboard("{Enter}");
  const menu = screen.getByRole("menu", { name: "Mais ações para Cabo USB" });
  expect(within(menu).getByRole("menuitem", { name: "Consultar" }).getAttribute("href")).toBe("/produtos/cabo");
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Excluir" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(trigger);

  await user.keyboard("{Enter}{ArrowDown}{Enter}");
  expect(excluir).toHaveBeenCalledWith(trigger);
});

test("comunica o processamento e bloqueia o acionamento repetido de uma ação do menu", async () => {
  const user = userEvent.setup();
  const remover = vi.fn();
  render(<RecordActions record="Cabo USB" actions={[
    { label: "Editar", onAction: vi.fn(), disabled: true },
    { label: "Remover", onAction: remover, loading: true },
  ]} />);

  expect(screen.getByRole("button", { name: "Editar" })).toHaveProperty("disabled", true);
  await user.click(screen.getByRole("button", { name: "Mais ações para Cabo USB" }));
  const item = screen.getByRole("menuitem", { name: "Remover" });
  expect(item.getAttribute("aria-disabled")).toBe("true");
  expect(item.getAttribute("aria-busy")).toBe("true");
  await user.keyboard("{Enter}");
  expect(remover).not.toHaveBeenCalled();
});

test("mantém o foco na ação que sobra quando o menu desaparece", async () => {
  const user = userEvent.setup();
  const estornar = { label: "Estornar peça", onAction: vi.fn() };
  const view = render(<RecordActions record="Tela" actions={[
    { label: "Consultar IMEIs", onAction: vi.fn(), loading: true }, estornar,
  ]} />);

  await user.tab();
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Estornar peça" }));
  view.rerender(<RecordActions record="Tela" actions={[estornar]} />);

  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Estornar peça" })));
  expect(screen.queryByRole("menu")).toBeNull();
});
