import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./dialog";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("adapta o diálogo à área visível do teclado sem perder foco ou retorno ao acionador", async () => {
  const viewport = Object.assign(new EventTarget(), { height: 700, offsetTop: 0, scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  const user = userEvent.setup();
  render(<Dialog><DialogTrigger>Abrir formulário</DialogTrigger><DialogContent>
    <form onSubmit={e => e.preventDefault()}>
      <DialogHeader><DialogTitle>Cadastro</DialogTitle><DialogDescription>Preencha os dados.</DialogDescription></DialogHeader>
      <DialogBody><label htmlFor="name">Nome</label><input id="name" /></DialogBody>
      <DialogFooter><button type="submit">Salvar</button></DialogFooter>
    </form>
  </DialogContent></Dialog>);
  const trigger = screen.getByRole("button", { name: "Abrir formulário" });
  await user.click(trigger);
  const input = screen.getByRole("textbox", { name: "Nome" });
  const dialog = screen.getByRole("dialog");
  await user.click(input);
  act(() => { viewport.height = 320; viewport.offsetTop = 40; viewport.dispatchEvent(new Event("resize")); });
  expect(dialog.style.getPropertyValue("--dialog-viewport-height")).toBe("320px");
  expect(dialog.style.getPropertyValue("--dialog-viewport-top")).toBe("40px");
  expect(document.activeElement).toBe(input);
  await user.type(input, "Ana");
  expect(input).toHaveProperty("value", "Ana");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(trigger);
  act(() => viewport.dispatchEvent(new Event("resize")));
});

test("revela o campo ativo apenas na rolagem interna quando o teclado redimensiona a área", async () => {
  const viewport = Object.assign(new EventTarget(), { height: 700, offsetTop: 0, scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  const user = userEvent.setup();
  render(<Dialog defaultOpen><DialogContent>
    <DialogHeader><DialogTitle>Produto</DialogTitle><DialogDescription>Informe os atributos.</DialogDescription></DialogHeader>
    <DialogBody style={{ overflowY: "auto" }}><label htmlFor="last">Último campo</label><input id="last" /></DialogBody>
    <DialogFooter><button>Salvar</button></DialogFooter>
  </DialogContent></Dialog>);
  const field = screen.getByRole("textbox", { name: "Último campo" });
  const body = field.closest("[data-dialog-body]") as HTMLElement;
  vi.spyOn(body, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 300, 200));
  vi.spyOn(field, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 310, 200, 40));
  await user.click(field);
  act(() => { viewport.height = 400; viewport.dispatchEvent(new Event("resize")); });
  await waitFor(() => expect(body.scrollTop).toBeGreaterThan(0));
  expect(document.activeElement).toBe(field);
  expect(document.documentElement.scrollTop).toBe(0);
});

test("não restringe o zoom manual e funciona sem VisualViewport", async () => {
  const viewport = Object.assign(new EventTarget(), { height: 200, offsetTop: 80, scale: 2 });
  vi.stubGlobal("visualViewport", viewport);
  const view = render(<Dialog defaultOpen><DialogContent><DialogTitle>Confirmação</DialogTitle><DialogDescription>Revise os dados.</DialogDescription></DialogContent></Dialog>);
  expect(screen.getByRole("dialog").style.getPropertyValue("--dialog-viewport-height")).toBe(`${window.innerHeight}px`);
  expect(screen.getByRole("dialog").style.getPropertyValue("--dialog-viewport-top")).toBe("0px");
  view.unmount();
  vi.stubGlobal("visualViewport", undefined);
  render(<Dialog defaultOpen><DialogContent><DialogTitle>Confirmação</DialogTitle><DialogDescription>Revise os dados.</DialogDescription></DialogContent></Dialog>);
  expect(screen.getByRole("dialog").style.getPropertyValue("--dialog-viewport-height")).toBe(`${window.innerHeight}px`);
});
