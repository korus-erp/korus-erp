import type { CaixaDetalhe, CaixaResumo, PaginaCaixas } from "../model/caixa";

export function caixaUrl(filialId: string, path = "", query = new URLSearchParams()) {
  const params = new URLSearchParams(query);
  params.set("filialId", filialId);
  return `/api/empresa/caixas${path}?${params}`;
}

export class ErroCaixa extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super("Falha ao consultar ou movimentar caixa.");
  }
}

export async function solicitarCaixa<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...options, cache: "no-store" });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ErroCaixa(response.status, data?.code);
  }
  return response.json() as Promise<T>;
}

export async function listarCaixas(url: string, signal: AbortSignal): Promise<PaginaCaixas> {
  const data = await solicitarCaixa<PaginaCaixas | CaixaResumo[]>(url, { signal });
  return Array.isArray(data) ? { itens: data, total: data.length, pagina: 1, limite: Math.max(1, data.length) } : data;
}

export function consultarCaixa(url: string, signal: AbortSignal): Promise<CaixaDetalhe> {
  return solicitarCaixa(url, { signal });
}
