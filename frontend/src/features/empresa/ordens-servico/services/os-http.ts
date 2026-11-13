import { isDetalhe, isPagina, isProposta, validarProposta, validarRecepcao, type Detalhe, type Pagina, type PropostaInput, type Recepcao } from "../model/os";
export class OsRequestError extends Error {
  constructor(readonly kind: "invalid" | "unauthenticated" | "forbidden" | "not-found" | "conflict" | "unavailable" | "unexpected") { super(kind); }
}
async function json(path: string, body: unknown, request: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try { response = await request(path, { method: body === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000), ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) }); }
  catch { throw new OsRequestError("unavailable"); }
  if (!response.ok) {
    const kinds = { 400: "invalid", 401: "unauthenticated", 403: "forbidden", 404: "not-found", 409: "conflict" } as const;
    throw new OsRequestError(kinds[response.status as keyof typeof kinds] ?? "unavailable");
  }
  try { return await response.json(); } catch { throw new OsRequestError("unexpected"); }
}
const path = (filialId: string | null, osId?: string, proposta = false) => `/api/empresa/ordens-servico${osId ? `/${encodeURIComponent(osId)}` : ""}${proposta ? "/propostas" : ""}${filialId ? `?filialId=${encodeURIComponent(filialId)}` : ""}`;
export async function listarOs(filialId: string | null, query: URLSearchParams, request: typeof fetch = fetch, signal?: AbortSignal): Promise<Pagina> {
  const url = path(filialId) + (query.toString() ? `${filialId ? "&" : "?"}${query}` : "");
  const value = await json(url, undefined, request, signal);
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
  const value = await json(path(filialId, osId, true), input, request);
  if (!value || typeof value !== "object" || !("proposta" in value) || !isProposta(value.proposta) || !("repetido" in value) || typeof value.repetido !== "boolean" || !("ordemServicoSituacao" in value) || value.ordemServicoSituacao !== "AGUARDANDO_DECISAO") throw new OsRequestError("unexpected");
}
export function mensagemOs(error: unknown): string {
  if (!(error instanceof OsRequestError)) return "Não foi possível confirmar o resultado. Tente novamente.";
  return ({ invalid: "Confira os dados informados.", unauthenticated: "Sua sessão expirou. Entre novamente.", forbidden: "Acesso negado para esta filial ou operação.", "not-found": "Ordem de serviço não encontrada.", conflict: "A operação conflita com o estado atual. Atualize a OS antes de prosseguir.", unavailable: "Não foi possível confirmar o resultado. Tente novamente com os mesmos dados.", unexpected: "A API retornou dados inesperados. A operação não pôde ser confirmada." })[error.kind];
}
