import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { korusBrand } from "@/config/brand";
import { empresaNavigationItems } from "../model/navigation";
const route = vi.hoisted(() => ({ pathname: "/app/locais" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams("filialId=filial&pagina=3"),
}));
afterEach(() => {
  cleanup();
  route.pathname = "/app/locais";
});
function Shell() {
  return (
    <ApplicationShell
      brand={korusBrand}
      contextLabel="Ambiente da empresa"
      headerTitle="Empresa autenticada"
      navigationLabel="Navegação da empresa"
      navigationItems={empresaNavigationItems}
      profileAction={<button>Sair</button>}
      profileInitials="AD"
      profileLabel="Administrador"
      preservedNavigationSearchParams={["filialId"]}
    >
      <p>Conteúdo da filial</p>
    </ApplicationShell>
  );
}
test("Estoque expande, recolhe e mantém rotas, filial e indicação do subitem ativo", async () => {
  const user = userEvent.setup();
  const view = render(<Shell />);
  const parent = screen.getByRole("button", { name: "Estoque" });
  expect(parent.getAttribute("aria-expanded")).toBe("true");
  expect(
    screen.getByRole("link", { name: "Locais" }).getAttribute("href"),
  ).toBe("/app/locais?filialId=filial");
  expect(
    screen.getByRole("link", { name: "Locais" }).getAttribute("aria-current"),
  ).toBe("page");
  expect(
    screen.getByRole("link", { name: "Movimentações" }).getAttribute("href"),
  ).toBe("/app/estoque?filialId=filial");
  expect(screen.queryByRole("link", { name: "Locais de estoque" })).toBeNull();
  await user.click(parent);
  expect(screen.queryByRole("link", { name: "Locais" })).toBeNull();
  route.pathname = "/app/estoque";
  view.rerender(<Shell />);
  expect(parent.getAttribute("aria-expanded")).toBe("true");
  expect(
    screen
      .getByRole("link", { name: "Movimentações" })
      .getAttribute("aria-current"),
  ).toBe("page");
  await user.click(
    screen.getByRole("button", { name: "Recolher menu lateral" }),
  );
  expect(
    screen.getByRole("link", { name: "Locais" }).getAttribute("title"),
  ).toBe("Locais");
  expect(screen.getByRole("link", { name: "Produtos" })).toBeTruthy();
});
test("menu mobile mantém submenu e fecha ao navegar", async () => {
  const user = userEvent.setup();
  render(<Shell />);
  await user.click(
    screen.getByRole("button", { name: "Abrir menu principal" }),
  );
  const navs = screen.getAllByRole("navigation", {
    name: "Navegação da empresa",
  });
  expect(navs).toHaveLength(2);
  const mobileLink = within(navs[1]).getByRole("link", { name: "Locais" });
  mobileLink.addEventListener("click", (event) => event.preventDefault());
  await user.click(mobileLink);
  expect(
    screen.getAllByRole("navigation", { name: "Navegação da empresa" }),
  ).toHaveLength(1);
});
