import { isDetalhe, isPagina, isProposta, validarProposta, validarRecepcao, type Detalhe, type Pagina, type PropostaInput, type Recepcao } from "../model/os";
import { isPagamentos, isPaginaPecas, type Pagamentos, type PaginaPecas, type PecasDocumento, type ResumoPecas } from "../model/documentos";
export class OsRequestError extends Error {
  constructor(readonly kind: "invalid" | "unauthenticated" | "forbidden" | "not-found" | "conflict" | "unavailable" | "unexpected") { super(kind); }
}
export async function json(path: string, body: unknown, request: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try { response = await request(path, { method: body === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000), ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) }); }
  catch { throw new OsRequestError("unavailable"); }
  if (!response.ok) {
    const kinds = { 400: "invalid", 401: "unauthenticated", 403: "forbidden", 404: "not-found", 409: "conflict" } as const;
    throw new OsRequestError(kinds[response.status as keyof typeof kinds] ?? "unavailable");
  }
  try { return await response.json(); } catch { throw new OsRequestError("unexpected"); }
}
type Subrecurso = "propostas" | "pecas" | "pagamentos";
const path = (filialId: string | null, osId?: string, sub?: Subrecurso) => `/api/empresa/ordens-servico${osId ? `/${encodeURIComponent(osId)}` : ""}${sub ? `/${sub}` : ""}${filialId ? `?filialId=${encodeURIComponent(filialId)}` : ""}`;
const resumoVazio: ResumoPecas = { quantidadeUtilizada: 0, quantidadeEstornada: 0, quantidadeAplicada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 };
export async function listarOs(filialId: string | null, query: URLSearchParams, request: typeof fetch = fetch, signal?: AbortSignal): Promise<Pagina> {
  const busca = query.has("cpf") || query.has("busca");
  const params = new URLSearchParams(filialId ? { filialId } : {});
  if (!busca) for (const [campo, valor] of query) params.append(campo, valor);
  const url = `/api/empresa/ordens-servico${busca ? "/busca" : ""}${params.size ? `?${params}` : ""}`;
  const value = await json(url, busca ? Object.fromEntries(query) : undefined, request, signal);
  if (!isPagina(value)) throw new OsRequestError("unexpected");
  return value;
}
export async function consultarOs(filialId: string | null, osId: string, request: typeof fetch = fetch, signal?: AbortSignal): Promise<Detalhe> {
  const value = await json(path(filialId, osId), undefined, request, signal);
  if (!isDetalhe(value)) throw new OsRequestError("unexpected");
  return value;
}
export async function abrirOs(filialId: string, input: Recepcao, request: typeof fetch = fetch): Promise<{ ordemServico: { id: string }; repetido: boolean }> {
  if (validarRecepcao(input)) throw new OsRequestError("invalid");
  const value = await json(path(filialId), input, request);
  if (!value || typeof value !== "object" || !("ordemServico" in value) || !("repetido" in value) || typeof value.repetido !== "boolean" || !isDetalhe({ ...value.ordemServico as object, propostas: [], propostaVigente: null, recibos: value.ordemServico && typeof value.ordemServico === "object" && "recibo" in value.ordemServico && value.ordemServico.recibo ? [value.ordemServico.recibo] : [] })) throw new OsRequestError("unexpected");
  return value as { ordemServico: { id: string }; repetido: boolean };
}
export async function publicarProposta(filialId: string, osId: string, input: PropostaInput, request: typeof fetch = fetch): Promise<void> {
  if (validarProposta(input)) throw new OsRequestError("invalid");
  const value = await json(path(filialId, osId, "propostas"), input, request);
  if (!value || typeof value !== "object" || !("proposta" in value) || !isProposta(value.proposta) || !("repetido" in value) || typeof value.repetido !== "boolean" || !("ordemServicoSituacao" in value) || value.ordemServicoSituacao !== "AGUARDANDO_DECISAO") throw new OsRequestError("unexpected");
}
export async function listarPecas(filialId: string, osId: string, query: URLSearchParams, request: typeof fetch = fetch, signal?: AbortSignal): Promise<PaginaPecas> {
  const url = path(filialId, osId, "pecas") + (query.toString() ? `&${query.toString()}` : "");
  const value = await json(url, undefined, request, signal);
  if (!isPaginaPecas(value)) throw new OsRequestError("unexpected");
  return value;
}
export async function consultarPagamentos(filialId: string, osId: string, request: typeof fetch = fetch, signal?: AbortSignal): Promise<Pagamentos> {
  const value = await json(path(filialId, osId, "pagamentos"), undefined, request, signal);
  if (!isPagamentos(value)) throw new OsRequestError("unexpected");
  return value;
}
export async function listarPecasDocumento(filialId: string, osId: string, request: typeof fetch = fetch, signal?: AbortSignal): Promise<PecasDocumento> {
  const itens: PaginaPecas["itens"] = [];
  let resumo = resumoVazio;
  let total = 0;
  let pagina = 1;
  do {
    const atual = await listarPecas(filialId, osId, new URLSearchParams({ pagina: String(pagina), limite: "100", limiteHistorico: "100" }), request, signal);
    itens.push(...atual.itens);
    resumo = atual.resumo;
    total = atual.total;
    if (!atual.itens.length) break;
    pagina += 1;
  } while (itens.length < total && pagina <= 10);
  return { itens, resumo, total, pagina: 1, limite: 100, limiteHistorico: 100, parcial: itens.length < total };
}
export function mensagemDocumento(error: unknown): string {
  if (!(error instanceof OsRequestError)) return "Documento indisponível. Tente novamente.";
  if (error.kind === "unauthenticated") return "Sua sessão expirou. Entre novamente.";
  if (error.kind === "unavailable") return "Documento indisponível no momento. Tente novamente.";
  return "Documento indisponível.";
}
export function mensagemOs(error: unknown): string {
  if (!(error instanceof OsRequestError)) return "Não foi possível confirmar o resultado. Tente novamente.";
  return ({ invalid: "Confira os dados informados.", unauthenticated: "Sua sessão expirou. Entre novamente.", forbidden: "Acesso negado para esta filial ou operação.", "not-found": "Ordem de serviço não encontrada.", conflict: "A operação conflita com o estado atual. Atualize a OS antes de prosseguir.", unavailable: "Não foi possível confirmar o resultado. Tente novamente com os mesmos dados.", unexpected: "Não foi possível confirmar o resultado. Atualize os dados antes de prosseguir." })[error.kind];
}
