import { cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import Page from "@/app/app/usuarios/page";

const session = vi.hoisted(() => ({ perfil: "OPERACIONAL" }));
vi.mock("@/features/session/services/server-session", () => ({
  getServerSession: async () => ({
    status: "authenticated",
    identity: {
      perfil: session.perfil,
      empresaId: "11111111-1111-4111-8111-111111111111",
    },
  }),
}));
vi.mock("@/features/session/components/route-access", () => ({
  RouteAccess: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./users-screen", () => ({
  UsersScreen: function UsersScreen({
    initialSelection,
  }: {
    initialSelection: { id: string } | null;
  }) {
    const [selection] = useState(initialSelection?.id ?? "lista");
    return (
      <>
        <p>Gestão autorizada de usuários</p>
        <p>Seleção: {selection}</p>
      </>
    );
  },
}));
afterEach(() => cleanup());
test("rota rejeita perfil operacional no servidor antes de montar a área", async () => {
  session.perfil = "OPERACIONAL";
  render(await Page({ searchParams: Promise.resolve({}) }));
  expect(screen.getByRole("heading", { name: "Acesso negado" })).toBeTruthy();
  expect(screen.queryByText("Gestão autorizada de usuários")).toBeNull();
});
test("rota monta a gestão apenas para administrador autenticado", async () => {
  session.perfil = "ADMINISTRADOR";
  render(await Page({ searchParams: Promise.resolve({}) }));
  expect(screen.getByText("Gestão autorizada de usuários")).toBeTruthy();
});
test("navegação Next para a lista no mesmo contexto reinicia a seleção anterior", async () => {
  session.perfil = "ADMINISTRADOR";
  const filialId = "22222222-2222-4222-8222-222222222222";
  const usuarioId = "33333333-3333-4333-8333-333333333333";
  const view = render(
    await Page({ searchParams: Promise.resolve({ filialId, usuarioId }) }),
  );
  expect(screen.getByText(`Seleção: ${usuarioId}`)).toBeTruthy();
  view.rerender(await Page({ searchParams: Promise.resolve({ filialId }) }));
  expect(screen.getByText("Seleção: lista")).toBeTruthy();
});
