import {
  filtrosClientes,
  paginaBuscaExata,
  type ClienteDetalhe,
  type ClienteSelecao,
  type ClienteEditavel,
  type ConsultaClientes,
  type PaginaClientes,
} from "../model/cliente";

type Contexto = { empresaId: string; filialId: string | null };

function base({ empresaId, filialId }: Contexto) {
  const filial = filialId ? `/filiais/${filialId}` : "";
  return `/api/empresa/empresas/${empresaId}${filial}/clientes`;
}

export class ClientesRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    mensagem?: string,
  ) {
    super(mensagem ?? "Falha na operação de Clientes.");
  }
}

async function requisitar<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  if (!response.ok) {
    const erro = await response.json().catch(() => null);
    throw new ClientesRequestError(
      response.status,
      erro?.code,
      typeof erro?.message === "string" ? erro.message : undefined,
    );
  }
  return response.json();
}

function corpo(method: "POST" | "PATCH", dados: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados) };
}

export async function listarClientes(ctx: Contexto, consulta: ConsultaClientes, signal: AbortSignal) {
  if (consulta.documento) {
    const { cliente } = await buscarCliente(ctx, consulta.documento, signal);
    return paginaBuscaExata(cliente, consulta.busca);
  }
  return requisitar<PaginaClientes>(`${base(ctx)}?${filtrosClientes(consulta)}`, { signal });
}

export function consultarCliente(ctx: Contexto, id: string, signal?: AbortSignal) {
  return requisitar<ClienteDetalhe>(`${base(ctx)}/${id}`, { signal });
}

export function selecionarCliente(ctx: { empresaId: string; filialId: string }, documento: string) {
  return requisitar<{ cliente: ClienteSelecao | null }>(
    base(ctx) + "/selecao", corpo("POST", { documento }),
  );
}

export function buscarCliente(ctx: Contexto, documento: string, signal?: AbortSignal) {
  return requisitar<{ cliente: ClienteDetalhe | null }>(`${base(ctx)}/busca`, {
    ...corpo("POST", { documento }),
    signal,
  });
}

export function cadastrarCliente(ctx: Contexto, dados: ClienteEditavel & { documento: string }) {
  return requisitar<ClienteDetalhe>(base(ctx), corpo("POST", dados));
}

export function editarCliente(
  ctx: Contexto,
  id: string,
  dados: Partial<ClienteEditavel> & { versaoEsperada: number },
) {
  return requisitar<ClienteDetalhe>(`${base(ctx)}/${id}`, corpo("PATCH", dados));
}
