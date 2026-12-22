import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { korusBrand, type BrandConfig } from "@/config/brand";
import { marcaParaEmpresa } from "@/config/white-label";
import { ApplicationShell } from "@/components/application-shell/application-shell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/app",
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(cleanup);

test("o shell aplica a marca da empresa atual aos controles e portais e retorna ao tema Korus sem publicação", () => {
  const a = marcaParaEmpresa("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", {
    versao: 7, temLogo: true, temFavicon: false,
    tema: { nome: "Loja A", primaria: "#42D674", secundaria: "#0F172A", cabecalho: "SECUNDARIA", cantos: "RETOS" },
    tokens: { primariaForte: "#339D5E", textoPrimario: "#000000", fundoCabecalho: "#0F172A", textoCabecalho: "#FFFFFF" },
  });
  const b = marcaParaEmpresa("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", {
    versao: 7, temLogo: true, temFavicon: false,
    tema: { nome: "Loja B", primaria: "#BB7744", secundaria: "#102040", cabecalho: "PADRAO", cantos: "PADRAO" },
    tokens: { primariaForte: "#885533", textoPrimario: "#FFFFFF", fundoCabecalho: "#FFFFFF", textoCabecalho: "#000000" },
  });
  const shell = (brand: BrandConfig) => <ApplicationShell brand={brand} headerTitle={brand.name}
    navigationLabel="Menu" navigationItems={[]} profileAction={null} accountHref="/app/minha-conta" profileLabel="Admin">
    <Dialog open><DialogContent><DialogTitle>Formulário</DialogTitle><DialogDescription>Dados da empresa</DialogDescription></DialogContent></Dialog>
  </ApplicationShell>;
  const view = render(shell(a));
  const raiz = () => view.container.querySelector<HTMLElement>("[data-application-shell]");
  expect(raiz()?.style.getPropertyValue("--brand-primary")).toBe("#42D674");
  expect(screen.getByRole("dialog").style.getPropertyValue("--brand-radius-control")).toBe("0");
  expect(view.container.querySelector("img")?.getAttribute("src")).toContain("empresa=aaaaaaaa");
  fireEvent.error(view.container.querySelector("img")!);
  expect(view.container.querySelector("img")?.getAttribute("src")).toContain("/assets/brand/");
  view.rerender(shell(b));
  expect(raiz()?.style.getPropertyValue("--brand-primary")).toBe("#BB7744");
  expect(raiz()?.style.getPropertyValue("--brand-header")).toBe("");
  expect(view.container.querySelector("img")?.getAttribute("src")).toContain("empresa=bbbbbbbb");
  view.rerender(shell(korusBrand));
  expect(raiz()?.style.getPropertyValue("--brand-primary")).toBe("var(--korus-green-500)");
  expect(view.container.querySelector("img")?.getAttribute("src")).toContain("korus-extenso-preto.svg");
});
