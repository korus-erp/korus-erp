import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { korusBrand, type BrandConfig } from "@/config/brand";
import { marcaParaEmpresa } from "@/config/white-label";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { BrandLogo } from "@/components/ui/brand-logo";
import { MarcaEmpresaProvider, useMarcaEmpresa } from "@/features/empresa/white-label/components/marca-empresa";
import { metadadosMarcaEmpresa } from "@/features/empresa/white-label/model/publicacao";

vi.mock("next/navigation", () => ({
  usePathname: () => "/app",
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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

function LogoDaEmpresa() {
  const { marca, onBrandFailure } = useMarcaEmpresa();
  return <BrandLogo brand={marca} onBrandFailure={onBrandFailure} />;
}

const faviconsDaAba = () => Array.from(document.head.querySelectorAll('link[rel="icon"]'),
  (icone) => icone.getAttribute("href"));

test.each([false, true])("a aba tem só um favicon e preserva o título da página quando houver (%s)", async (tituloDaPagina) => {
  const marca = { ...korusBrand, name: "Loja publicada", logoWideUrl: "/logo-publicado.png" };
  const metadados = metadadosMarcaEmpresa(marca, "/favicon-publicado.png");
  const tituloAnterior = document.title;
  const tituloInicial = tituloDaPagina ? "Detalhes | Korus" : metadados.title;
  document.title = tituloInicial;
  const repositorio = vi.fn().mockResolvedValue(new Response("favicon", { headers: { "content-type": "image/png" } }));
  vi.stubGlobal("fetch", repositorio);
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:favicon-publicado"; }
    static revokeObjectURL() {}
  });

  try {
    const view = render(<MarcaEmpresaProvider marca={marca} metadados={metadados}><LogoDaEmpresa /></MarcaEmpresaProvider>);
    expect(faviconsDaAba()).toEqual([korusBrand.logoUrl]);
    await waitFor(() => expect(faviconsDaAba()).toEqual(["blob:favicon-publicado"]));
    expect(repositorio).toHaveBeenCalledOnce();
    fireEvent.error(screen.getByRole("img", { name: marca.name }));
    expect(screen.getByRole("img", { name: "Korus" })).toBeTruthy();
    expect(document.title).toBe(tituloDaPagina ? tituloInicial : metadadosMarcaEmpresa(korusBrand).title);
    expect(faviconsDaAba()).toEqual([korusBrand.logoUrl]);
    view.unmount();
    expect(document.title).toBe(tituloInicial);
    expect(faviconsDaAba()).toEqual([]);
  } finally {
    document.title = tituloAnterior;
  }
});

test("favicon publicado indisponível aplica a marca Korus ao ambiente", async () => {
  const marca = { ...korusBrand, name: "Loja publicada", logoWideUrl: "/logo-publicado.png" };
  const metadados = metadadosMarcaEmpresa(marca, "/favicon-publicado.png");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.redirect("http://localhost/assets/brand/logo-korus.svg")));
  render(<MarcaEmpresaProvider marca={marca} metadados={metadados}><LogoDaEmpresa /></MarcaEmpresaProvider>);
  expect(await screen.findByRole("img", { name: "Korus" })).toBeTruthy();
  expect(faviconsDaAba()).toEqual([korusBrand.logoUrl]);
});

test("uma nova versão substitui o candidato anterior e libera a imagem antiga", async () => {
  const marca = { ...korusBrand, name: "Loja publicada" };
  const liberarUrl = vi.fn();
  const criarUrl = vi.fn().mockReturnValueOnce("blob:versao-7").mockReturnValueOnce("blob:versao-8");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = criarUrl;
    static revokeObjectURL = liberarUrl;
  });
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async () =>
    new Response("favicon", { headers: { "content-type": "image/png" } })));
  const publicada = (versao: number) =>
    <MarcaEmpresaProvider marca={marca} metadados={metadadosMarcaEmpresa(marca, `/favicon-publicado.png?versao=${versao}`)}>
      <LogoDaEmpresa />
    </MarcaEmpresaProvider>;

  const view = render(publicada(7));
  await waitFor(() => expect(faviconsDaAba()).toEqual(["blob:versao-7"]));
  view.rerender(publicada(8));
  expect(faviconsDaAba()).toEqual([korusBrand.logoUrl]);
  expect(liberarUrl).toHaveBeenCalledWith("blob:versao-7");
  await waitFor(() => expect(faviconsDaAba()).toEqual(["blob:versao-8"]));
  view.unmount();
  expect(liberarUrl).toHaveBeenCalledWith("blob:versao-8");
  expect(faviconsDaAba()).toEqual([]);
});
