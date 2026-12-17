import { parametrosConsultaHistorico, type Filtros } from "../model/filtros-historico";
import type { CabecalhoVenda, Pagina } from "../model/historico";
import { solicitarPdv } from "./pdv-http";

type Resumo = { concluidas: number; comDevolucao: number; canceladas: number };
export type Resultado = Pagina<CabecalhoVenda> & { resumo: Resumo; vendedores?: { id: string; nome: string }[] };
export const resumoVazio: Resumo = { concluidas: 0, comDevolucao: 0, canceladas: 0 };

export async function buscarClienteHistorico(filialId: string, documento: string, signal: AbortSignal) {
  const { cliente } = await solicitarPdv<{ cliente: { id: string } | null }>(filialId, "/clientes/busca", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documento }),
    signal,
  });
  return cliente;
}

export function consultarHistorico(filialId: string, filtros: Filtros, params: URLSearchParams, signal: AbortSignal) {
  return solicitarPdv<Resultado>(filialId, "?" + parametrosConsultaHistorico(filtros, params), { signal });
}
