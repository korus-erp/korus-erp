import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import RootLayout from "@/app/layout";
import { LoginForm } from "@/features/session/components/login-form";
import { LogoutButton } from "@/features/session/components/logout-button";

vi.mock("@/features/session/services/login-service", async importOriginal => ({
  ...await importOriginal<object>(), login: async () => ({ perfil: "SUPER_ADMIN" }),
}));
vi.mock("@/features/session/services/logout-service", () => ({ logout: async () => {} }));

afterEach(() => { cleanup(); vi.useRealTimers(); });

// Supply the router boundary: navigation replaces the page, while the actual
// RootLayout remains mounted. This does not emulate Next's network transport.
function Routes() {
  const [path, setPath] = useState("/login");
  const router: AppRouterInstance = {
    bfcacheId: "toast-navigation-test",
    push: setPath, replace: setPath, refresh() {}, back() {}, forward() {}, prefetch() {},
  };
  return <AppRouterContext.Provider value={router}>
    {path === "/login" ? <LoginForm /> : <main><h1>Painel administrativo</h1><LogoutButton /></main>}
  </AppRouterContext.Provider>;
}

async function login() {
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "admin@korus.com" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "SenhaSegura123!" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Entrar" })); });
}

it("mantém avisos e tempo restante no RootLayout ao navegar pelo login e logout", async () => {
  vi.useFakeTimers();
  render(<RootLayout><Routes /></RootLayout>, { container: document });
  await login();
  expect(screen.getByRole("heading", { name: "Painel administrativo" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Fechar aviso: Acesso confirmado" })).toBeTruthy();
  act(() => vi.advanceTimersByTime(2000));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sair" })); });
  expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Fechar aviso: Acesso confirmado" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Fechar aviso: Sessão encerrada" })).toBeTruthy();
  act(() => vi.advanceTimersByTime(2975));
  expect(screen.getByRole("button", { name: "Fechar aviso: Acesso confirmado" })).toBeTruthy();
  act(() => vi.advanceTimersByTime(25));
  expect(screen.queryByRole("button", { name: "Fechar aviso: Acesso confirmado" })).toBeNull();
  expect(screen.getByRole("button", { name: "Fechar aviso: Sessão encerrada" })).toBeTruthy();
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.queryByLabelText("Notificações")?.childElementCount).toBe(0);
});

it("encerra avisos ao remontar o documento completo", async () => {
  vi.useFakeTimers();
  render(<RootLayout><Routes /></RootLayout>, { container: document });
  await login();
  expect(screen.getByRole("button", { name: "Fechar aviso: Acesso confirmado" })).toBeTruthy();
  cleanup();
  render(<RootLayout><Routes /></RootLayout>, { container: document });
  expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Fechar aviso: Acesso confirmado" })).toBeNull();
});
