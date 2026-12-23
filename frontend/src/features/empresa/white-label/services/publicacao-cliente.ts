import { korusBrand } from "@/config/brand";
import { lerPublicacaoEmpresa, resolverMarcaEmpresa } from "../model/publicacao";

export async function consultarMarcaDoDocumento(empresaId: string, signal: AbortSignal) {
  try {
    const resposta = await fetch("/api/empresa/white-label/publicado", {
      cache: "no-store", credentials: "same-origin", signal,
    });
    if (resposta.ok) return resolverMarcaEmpresa(empresaId, lerPublicacaoEmpresa(await resposta.json())).marca;
  } catch {
    // O comprovante continua disponível com o tema padrão.
  }
  return korusBrand;
}

export async function consultarFaviconPublicado(url: string, signal: AbortSignal) {
  const resposta = await fetch(url, {
    cache: "no-store", credentials: "same-origin", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if (!resposta.ok || resposta.headers.get("content-type") !== "image/png") return null;
  return resposta.blob();
}
