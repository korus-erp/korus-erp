import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { korusAdminBrand, korusBrand, type BrandConfig } from "@/config/brand";
import { empresaNavigationForPerfil } from "../model/navigation";
const route = vi.hoisted(() => ({ pathname: "/app/locais" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams("filialId=filial&pagina=3"),
}));
afterEach(() => {
  cleanup();
  route.pathname = "/app/locais";
  vi.unstubAllGlobals();
});
function Shell({
  brand = korusBrand,
  perfil = "ADMINISTRADOR",
}: {
  brand?: BrandConfig;
  perfil?: "ADMINISTRADOR" | "OPERACIONAL";
}) {
  return (
    <ApplicationShell
      brand={brand}
      headerTitle="Empresa autenticada"
      navigationLabel="Navegação da empresa"
      navigationItems={empresaNavigationForPerfil(perfil, ["CATALOGO", "ESTOQUE", "VENDAS_CAIXA", "ORDENS_SERVICO"])}
      profileAction={<button>Sair</button>}
      accountHref="/app/minha-conta"
      profileLabel="Administrador"
      profileName="Ana Oliveira"
      preservedNavigationSearchParams={["filialId"]}
    >
      <p>Conteúdo da filial</p>
    </ApplicationShell>
  );
}
test.each([
  { environment: "empresa", brand: korusBrand },
  { environment: "Super Admin", brand: korusAdminBrand },
])("marca oficial na sidebar $environment expandida e recolhida", async ({ brand }) => {
  const user = userEvent.setup();
  const view = render(<Shell brand={brand} />);
  const sidebar = view.container.querySelector("[data-shell-sidebar]");
  const logo = sidebar?.querySelector("[data-shell-logo]");
  expect(logo?.getAttribute("aria-label")).toBe("Korus");
  expect(logo?.querySelector("img")?.getAttribute("src")).toBe(
    "/assets/brand/korus-extenso-preto.svg",
  );
  expect(logo?.textContent).toBe("");
  expect(sidebar?.querySelector("[data-shell-context]")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Recolher menu lateral" }));
  expect(sidebar?.getAttribute("data-collapsed")).toBe("true");
  expect(logo?.querySelector("img")?.getAttribute("src")).toBe(
    "/assets/brand/logo-korus.svg",
  );
  expect(logo?.getAttribute("aria-label")).toBe("Korus");
  await user.click(screen.getByRole("button", { name: "Expandir menu lateral" }));
  expect(sidebar?.getAttribute("data-collapsed")).toBe("false");
});

test("marca sem logo extensa usa a logo compacta no cabeçalho aberto", () => {
  const view = render(<Shell brand={{ ...korusBrand, logoWideUrl: undefined }} />);
  const logo = view.container.querySelector("[data-shell-logo]");
  expect(logo?.querySelector("img")?.getAttribute("src")).toBe(
    "/assets/brand/logo-korus.svg",
  );
  expect(logo?.getAttribute("aria-label")).toBe("Korus");
});

test("marca sem logos usa o símbolo textual existente", () => {
  const view = render(
    <Shell brand={{ ...korusBrand, logoUrl: undefined, logoWideUrl: undefined }} />,
  );
  const logo = view.container.querySelector("[data-shell-logo]");
  expect(logo?.textContent).toBe("K");
  expect(logo?.getAttribute("aria-label")).toBe("Korus");
  expect(logo?.querySelector("img")).toBeNull();
});

test("Estoque expande, recolhe e mantém rotas, filial e indicação do subitem ativo", async () => {
  const user = userEvent.setup();
  const view = render(<Shell />);
  const parent = screen.getByRole("button", { name: "Estoque" });
  expect(parent.getAttribute("aria-expanded")).toBe("true");
  expect(parent.querySelector("svg")?.classList.contains("lucide-layers-3")).toBe(true);
  const submenu = document.getElementById(parent.getAttribute("aria-controls") ?? "");
  expect(submenu?.classList.contains("grid-rows-[1fr]")).toBe(true);
  expect(submenu?.hasAttribute("inert")).toBe(false);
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
  expect(submenu?.classList.contains("grid-rows-[0fr]")).toBe(true);
  expect(submenu?.getAttribute("aria-hidden")).toBe("true");
  expect(submenu?.hasAttribute("inert")).toBe(true);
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
test("admin vê Usuários com contexto preservado e operacional não recebe o link", async () => {
  const view = render(<Shell />);
  expect(
    screen.getByRole("link", { name: "Usuários" }).getAttribute("href"),
  ).toBe("/app/usuarios?filialId=filial");
  view.rerender(<Shell perfil="OPERACIONAL" />);
  expect(screen.queryByRole("link", { name: "Usuários" })).toBeNull();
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
  expect(navs).toHaveLength(1);
  const mobileSidebar = navs[0].closest("[data-shell-sidebar]");
  expect(mobileSidebar?.querySelector("[data-shell-logo] img")?.getAttribute("src")).toBe(
    "/assets/brand/korus-extenso-preto.svg",
  );
  const mobileLink = within(navs[0]).getByRole("link", { name: "Locais" });
  mobileLink.addEventListener("click", (event) => event.preventDefault());
  await user.click(mobileLink);
  expect(
    screen.getAllByRole("navigation", { name: "Navegação da empresa" }),
  ).toHaveLength(1);
});

test.each(["Super Admin", "Administrador", "Operacional"])("rodapé mobile de %s mantém identidade antes de Sair e retorna o foco ao fechar", async (perfil) => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const user = userEvent.setup();
  const view = render(<ApplicationShell brand={korusBrand} headerTitle="Korus" navigationLabel="Navegação"
    navigationItems={empresaNavigationForPerfil("OPERACIONAL", ["CATALOGO", "ESTOQUE", "VENDAS_CAIXA", "ORDENS_SERVICO"])} profileAction={<button>Sair</button>}
    accountHref="/app/minha-conta" profileLabel={perfil} profileName="Ana Oliveira"><p>Conteúdo</p></ApplicationShell>);
  expect(view.container.querySelector("[data-shell-header]")?.textContent).not.toContain("Sair");
  const opener = screen.getByRole("button", { name: "Abrir menu principal" });
  await user.click(opener);
  const menu = screen.getByRole("dialog", { name: "Menu principal" });
  const footer = menu.querySelector("[data-shell-profile]");
  expect(footer?.textContent).toContain(perfil);
  expect(footer?.textContent).toContain("Ana Oliveira");
  expect(footer?.textContent).not.toContain("usuario-real");
  const conta = within(menu).getByRole("button", {name:/Menu da conta/});
  expect(conta.textContent).toContain("AO");
  conta.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("menuitem",{name:"Configurações"}).getAttribute("href")).toBe("/app/minha-conta");
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(conta);
  expect(menu.contains(document.activeElement)).toBe(true);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
});
