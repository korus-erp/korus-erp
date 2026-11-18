import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { LogoutButton, LogoutMenuItem, LogoutProvider } from "./logout-button";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { korusBrand } from "@/config/brand";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/app/dashboard", useSearchParams: () => new URLSearchParams() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

test("Sair impede duplicidade, mantém erro recuperável e permite nova tentativa", async () => {
  let finish: (response: Response) => void = () => {};
  const request = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(<LogoutProvider><LogoutButton /></LogoutProvider>);
  await user.dblClick(screen.getByRole("button", { name: "Sair" }));
  expect(request).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "Saindo..." })).toHaveProperty("disabled", true);
  finish(new Response(null, { status: 503 }));
  expect((await screen.findByRole("alert")).textContent).toContain("Não foi possível sair agora");
  expect(router.replace).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Sair" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledTimes(2);
});

test("fechar e reabrir a sidebar preserva logout pendente e seu erro recuperável", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let finish: (response: Response) => void = () => {};
  const request = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  render(<LogoutProvider><ApplicationShell brand={korusBrand} headerTitle="Korus" navigationLabel="Navegação" navigationItems={[]}
    profileAction={<LogoutMenuItem />} accountHref="/app/minha-conta" profileLabel="Operacional"><p>Conteúdo</p></ApplicationShell></LogoutProvider>);
  await user.click(screen.getByRole("button", { name: "Abrir menu principal" }));
  const abrirConta = () => user.click(screen.getByRole("button", { name: /Menu da conta/ }));
  await abrirConta();
  await user.click(screen.getByRole("menuitem", { name: "Sair da conta" }));
  await user.keyboard("{Escape}{Escape}");
  await user.click(screen.getByRole("button", { name: "Abrir menu principal" }));
  await abrirConta();
  expect(screen.getByRole("menuitem", {name:"Saindo..."}).getAttribute("aria-disabled")).toBe("true");
  expect(request).toHaveBeenCalledOnce();
  finish(new Response(null, { status: 503 }));
  expect((await screen.findByRole("alert")).textContent).toContain("Não foi possível sair agora");
  expect(screen.getByRole("menuitem",{name:"Sair da conta"})).toBeTruthy();
});
