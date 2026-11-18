import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ResponsiveRecordContent } from "./record-card";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("lista própria usa a mesma ficha e troca de apresentação sem duplicar ações", async () => {
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("matchMedia", () => media);
  const click = vi.fn();
  const action = <button onClick={click}>Consultar</button>;
  const view = render(<ul><li><ResponsiveRecordContent title="Produto" fields={[
    { label: "Quantidade", value: 2 }, { label: "Observação", value: "Sem dano", fullWidth: true },
  ]} actions={action} desktop={<div>Registro desktop {action}</div>} /></li></ul>);
  expect(screen.getByRole("heading", { name: "Produto" })).toBeTruthy();
  expect(screen.getByText("Sem dano").closest("[data-record-field]")?.classList.contains("col-span-2")).toBe(true);
  expect(screen.getAllByRole("button", { name: "Consultar" })).toHaveLength(1);
  await userEvent.setup().click(screen.getByRole("button", { name: "Consultar" }));
  expect(click).toHaveBeenCalledOnce();
  act(() => { media.matches = false; media.dispatchEvent(new Event("change")); });
  expect(screen.getByText("Registro desktop")).toBeTruthy();
  expect(view.container.querySelector("dl")).toBeNull();
  expect(screen.getAllByRole("button", { name: "Consultar" })).toHaveLength(1);
});
