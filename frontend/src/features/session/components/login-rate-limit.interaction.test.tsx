import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { LoginForm } from "./login-form";
import { ToastProvider } from "@/components/ui/toast";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function fill() {
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "pessoa@teste.com" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "Senha123" } });
}

test("429 informa prazo no formulário, preserva valores, bloqueia envio e libera após contagem sem toast/retry", async () => {
  vi.useFakeTimers();
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "3" } }))
    .mockResolvedValueOnce(Response.json({ usuarioId: "id", perfil: "SUPER_ADMIN", empresaId: null, filialId: null }));
  vi.stubGlobal("fetch", request);
  render(<ToastProvider><LoginForm /></ToastProvider>); fill();
  const button = screen.getByRole("button", { name: "Entrar na plataforma" });
  await act(async () => { fireEvent.click(button); });
  expect(screen.getByRole("alert").textContent).toContain("Muitas tentativas de acesso. Tente novamente mais tarde.");
  expect(screen.getByRole("alert").textContent).toContain("3 segundos");
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>("E-mail").value).toBe("pessoa@teste.com");
  expect(screen.getByLabelText<HTMLInputElement>("Senha").value).toBe("Senha123");
  await act(async () => { fireEvent.submit(button.closest("form")!); await vi.advanceTimersByTimeAsync(1000); });
  expect(request).toHaveBeenCalledTimes(1); expect(screen.getByRole("alert").textContent).toContain("2 segundos");
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(button.hasAttribute("disabled")).toBe(false); expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("status")).toBeNull();
  await act(async () => { fireEvent.click(button); });
  expect(request).toHaveBeenCalledTimes(2); expect(router.replace).toHaveBeenCalledWith("/admin/dashboard");
});

test.each([429, 503])("%s sem prazo válido mantém erro neutro, sem toast e permite ação explícita", async status => {
  const request = vi.fn().mockResolvedValue(new Response(null, { status, headers: { "Retry-After": "inválido" } }));
  vi.stubGlobal("fetch", request);
  render(<ToastProvider><LoginForm /></ToastProvider>); fill();
  const button = screen.getByRole("button", { name: "Entrar na plataforma" });
  await act(async () => { fireEvent.click(button); });
  expect(screen.getByRole("alert").textContent).toContain(status === 429 ? "Muitas tentativas" : "Não foi possível entrar agora");
  expect(button.hasAttribute("disabled")).toBe(false); expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("status")).toBeNull(); expect(router.replace).not.toHaveBeenCalled();
});
