import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { PasswordInput } from "./password-input";

afterEach(cleanup);

test("mostrar e ocultar senha preserva o valor e não envia o formulário", async () => {
  const submit = vi.fn(event => event.preventDefault());
  const user = userEvent.setup();
  render(<form onSubmit={submit}><label htmlFor="password">Senha</label><PasswordInput id="password" name="senha" /></form>);
  const field = screen.getByLabelText("Senha");
  await user.type(field, "Exemplo123!");
  expect(field.getAttribute("type")).toBe("password");
  await user.click(screen.getByRole("button", { name: "Mostrar senha" }));
  expect(field.getAttribute("type")).toBe("text");
  expect(field).toHaveProperty("value", "Exemplo123!");
  expect(screen.getByRole("button", { name: "Ocultar senha" }).getAttribute("aria-pressed")).toBe("true");
  await user.keyboard("{Enter}");
  expect(field.getAttribute("type")).toBe("password");
  expect(field).toHaveProperty("value", "Exemplo123!");
  expect(submit).not.toHaveBeenCalled();
});

test("não permite revelar a senha enquanto o campo está desabilitado", async () => {
  render(<PasswordInput aria-label="Senha" disabled defaultValue="Exemplo123!" />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Mostrar senha" }));
  expect(screen.getByLabelText("Senha").getAttribute("type")).toBe("password");
});
