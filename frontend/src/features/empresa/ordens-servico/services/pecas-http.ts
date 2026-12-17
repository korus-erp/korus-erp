import { locaisRequest } from "@/features/empresa/locais/services/locais-http";
import type { Local, Pagina } from "@/features/empresa/locais/model/local";
import { consultarUnidade } from "@/features/empresa/produtos/services/catalogo-actions-service";
import { OsRequestError } from "./os-http";

export async function listarLocaisAtivos(filialId: string, signal: AbortSignal): Promise<Local[]> {
  const locais: Local[] = [];
  for (let pagina = 1; ; pagina += 1) {
    signal.throwIfAborted();
    const resposta = await locaisRequest<Pagina<Local>>(filialId, "", { ativo: "true", pagina: String(pagina), limite: "100" });
    locais.push(...resposta.itens);
    if (locais.length >= resposta.total) return locais.filter(local => local.ativo);
    if (!resposta.itens.length) throw new OsRequestError("unexpected");
  }
}

export async function consultarImeisDasPecas(empresaId: string, filialId: string, produtoId: string, unidades: string[], signal: AbortSignal) {
  const imeis = new Map<string, string>();
  let incompletas = 0;
  for (let indice = 0; indice < unidades.length; indice += 10) {
    signal.throwIfAborted();
    const respostas = await Promise.allSettled(unidades.slice(indice, indice + 10).map(id => consultarUnidade(empresaId, filialId, id, signal)));
    for (const resposta of respostas) {
      if (resposta.status === "rejected" || resposta.value.produtoId !== produtoId) incompletas += 1;
      else if (resposta.value.imeis.length) imeis.set(resposta.value.id, resposta.value.imeis.join(" · "));
    }
  }
  return { imeis, incompletas };
}
