import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import { AuthLayout } from "./auth-layout";

afterEach(cleanup);

test("as logos mobile e desktop oferecem retorno semântico à landing pelo teclado", async () => {
  render(<AuthLayout><h1>Entrar</h1></AuthLayout>);
  const links = screen.getAllByRole("link", { name: "Korus, voltar à página inicial" });
  expect(links).toHaveLength(2);
  for (const link of links) {
    expect(link.getAttribute("href")).toBe("/");
    expect(link.querySelector("img")?.getAttribute("alt")).toBe("Korus");
  }
  await userEvent.setup().tab();
  expect(document.activeElement).toBe(links[0]);
  expect(screen.getByRole("heading", { name: "Entrar" })).toBeTruthy();
});
