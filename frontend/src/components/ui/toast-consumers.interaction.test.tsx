import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ToastProvider } from "./toast";
import { LoginForm } from "@/features/session/components/login-form";
import { AdministradorCreateScreen } from "@/features/super-admin/administradores/components/administrador-create-screen";
import { CategoriesScreen } from "@/features/empresa/categorias/components/categories-screen";

const services = vi.hoisted(() => ({ login: vi.fn(), create: vi.fn(), replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: services.replace, push: services.push, refresh: services.refresh }) }));
vi.mock("@/features/session/services/login-service", async importOriginal => ({ ...await importOriginal<object>(), login: services.login }));
vi.mock("@/features/super-admin/empresas/services", () => ({ empresasService: { get: async () => ({ id: "empresa", nomeFantasia: "Korus", status: "ATIVA" }) } }));
vi.mock("@/features/super-admin/administradores/services/administradores-service", async importOriginal => ({ ...await importOriginal<object>(), administradoresService: { create: services.create } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("autenticação: resume validação uma vez, mantém detalhes e dados após falha", async () => {
  const user = userEvent.setup(); services.login.mockRejectedValue(new Error("internal-secret"));
  render(<ToastProvider><LoginForm /></ToastProvider>);
  await user.click(screen.getByRole("button", { name: "Entrar" }));
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(screen.getByLabelText("E-mail").getAttribute("aria-invalid")).toBe("true");
  await user.type(screen.getByLabelText("E-mail"), "admin@korus.com");
  await user.type(screen.getByLabelText("Senha"), "SenhaSegura123!");
  await user.click(screen.getByRole("button", { name: "Entrar" }));
  expect(await screen.findByText("Não foi possível concluir")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Não foi possível entrar");
  expect(screen.getByLabelText<HTMLInputElement>("E-mail").value).toBe("admin@korus.com");
  expect(screen.queryByText("internal-secret")).toBeNull();
});

it("Super Admin: sucesso só depois do cadastro confirmado e sem afirmar envio de convite", async () => {
  const user = userEvent.setup(); let resolve: (value: { id: string }) => void = () => {};
  services.create.mockImplementation(() => new Promise(done => { resolve = done; }));
  render(<ToastProvider><AdministradorCreateScreen empresaId="empresa" returnHref="/admin/empresas" /></ToastProvider>);
  await user.type(await screen.findByLabelText("Nome completo"), "Maria Silva");
  await user.type(screen.getByLabelText("E-mail"), "maria@korus.com");
  await user.click(screen.getByRole("button", { name: "Cadastrar administrador" }));
  expect(screen.queryByRole("button", { name: "Fechar aviso: Administrador cadastrado" })).toBeNull();
  resolve({ id: "admin" });
  const close = await screen.findByRole("button", { name: "Fechar aviso: Administrador cadastrado" });
  expect(within(close.closest('[role="status"]') as HTMLElement).getByText("O convite ainda não foi solicitado.")).toBeTruthy();
  expect(services.push).toHaveBeenCalled();
});

it("empresa: falha no diálogo permanece explicada e preserva o nome preenchido", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("fetch", vi.fn(async (_input, init) => init?.method === "POST" ? new Response(null, { status: 409 }) : Response.json({ itens: [], total: 0, pagina: 1, limite: 20 })));
  render(<ToastProvider><CategoriesScreen empresaId="11111111-1111-4111-8111-111111111111" filialIdAtiva="22222222-2222-4222-8222-222222222222" perfil="ADMINISTRADOR" initialQuery={{ busca: "", pagina: 1, limite: 20 }} /></ToastProvider>);
  await user.click(await screen.findByRole("button", { name: "Nova categoria" }));
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Nome" });
  await user.type(input, "Capas"); fireEvent.submit(input.closest("form")!);
  expect(await screen.findByText("Não foi possível concluir")).toBeTruthy();
  expect(input.value).toBe("Capas"); expect(within(screen.getByRole("dialog")).getByRole("alert")).toBeTruthy();
});
