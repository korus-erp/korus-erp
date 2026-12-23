import { korusBrand, type BrandConfig } from "@/config/brand";
import { lerTemaPublicado, marcaParaEmpresa, urlMidiaPublicada } from "@/config/white-label";
import { isUuid } from "@/features/empresa/model/identifiers";

export function lerPublicacaoEmpresa(valor: unknown) {
  if (!valor || typeof valor !== "object" || !("empresa" in valor) || typeof valor.empresa !== "string" || !isUuid(valor.empresa)) return null;
  const publicacao = lerTemaPublicado("publicacao" in valor ? valor.publicacao : null);
  return { empresa: valor.empresa, publicacao };
}

export function resolverMarcaEmpresa(empresaId: string | null, dados: ReturnType<typeof lerPublicacaoEmpresa>) {
  const padrao = { marca: korusBrand, favicon: korusBrand.logoUrl! };
  if (!dados?.publicacao || dados.empresa !== empresaId) return padrao;
  const { empresa, publicacao } = dados;
  return {
    marca: marcaParaEmpresa(empresa, publicacao),
    favicon: publicacao.temFavicon ? urlMidiaPublicada(empresa, "favicon", publicacao.versao) : padrao.favicon,
  };
}

export function metadadosMarcaEmpresa(marca: BrandConfig, favicon = korusBrand.logoUrl!) {
  return { title: `${marca.name} | Ambiente da empresa`, favicon };
}
