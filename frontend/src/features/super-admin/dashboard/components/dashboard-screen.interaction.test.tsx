import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import DashboardError from "../../../../app/(super-admin)/admin/dashboard/error";
import { DashboardScreen } from "./dashboard-screen";

afterEach(() => cleanup());

const zeroed = {
  empresasCadastradas: 0,
  empresasAtivas: 0,
  empresasBloqueadas: 0,
  usuariosHabilitados: 0,
  filiaisAtivas: 0,
  convitesPendentes: 0,
};

test("apresenta indicadores reais com rótulo e descrição visíveis", () => {
  render(
    <DashboardScreen
      data={{
        ...zeroed,
        empresasCadastradas: 4,
        empresasAtivas: 3,
        usuariosHabilitados: 8,
        filiaisAtivas: 6,
        convitesPendentes: 2,
      }}
    />,
  );
  expect(screen.getByRole("heading", { level: 1, name: "Dashboard administrativo" })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: "Indicadores administrativos" })).toBeTruthy();
  expect(screen.getByText("Empresas cadastradas")).toBeTruthy();
  expect(screen.getByText("Total de empresas")).toBeTruthy();
  expect(screen.queryByText("Nenhum registro administrativo encontrado")).toBeNull();
});

test("mostra estado vazio quando todas as contagens reais são zero", () => {
  render(<DashboardScreen data={zeroed} />);
  expect(screen.getByText("Nenhum registro administrativo encontrado")).toBeTruthy();
  expect(screen.getByText("Os indicadores estão disponíveis, mas ainda não há registros contabilizados.")).toBeTruthy();
  expect(screen.queryByText(/indicador(?:es)? indisponível/i)).toBeNull();
  expect(screen.queryByText("Empresas cadastradas")).toBeNull();
});

test("não interpreta indicador indisponível como contagem zero", () => {
  render(<DashboardScreen data={{ ...zeroed, convitesPendentes: null }} />);
  expect(screen.getByText("Empresas cadastradas")).toBeTruthy();
  expect(screen.getByText("Indisponível")).toBeTruthy();
  expect(screen.queryByText("Nenhum registro administrativo encontrado")).toBeNull();
});

test("estado de erro usa o retry do próprio Next", async () => {
  const retry = vi.fn();
  const user = userEvent.setup();
  render(<DashboardError error={new Error("falha administrativa")} retry={retry} />);
  await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(retry).toHaveBeenCalledTimes(1);
});
