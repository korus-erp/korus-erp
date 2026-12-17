import { isProduto, isProdutoExcluido, type Produto, type ProdutoExcluido } from "../model/produto.ts";
import { normalizeProdutoInput, type ProdutoInput } from "../model/produto-input.ts";
import { isUnidadeFisica, isUnidadesPage, normalizeUnidadeInput, type UnidadeFisica, type UnidadeInput, type UnidadesPage } from "../model/unidade-fisica.ts";
import { isUuid } from "../../model/identifiers.ts";
import { CatalogoRequestError } from "./catalogo-service.ts";

function path(empresaId: string, filialId: string, recurso: string, id?: string) {
  if (![empresaId, filialId, ...(id ? [id] : [])].every(isUuid)) throw new CatalogoRequestError("invalid");
  return `/api/empresa/empresas/${encodeURIComponent(empresaId)}/filiais/${encodeURIComponent(filialId)}/${recurso}${id ? `/${encodeURIComponent(id)}` : ""}`;
}
async function requestJson(url: string, method: "GET" | "POST" | "PATCH" | "DELETE", body: unknown, request: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await request(url, {
      method, credentials: "same-origin", cache: "no-store",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    });
  } catch { throw new CatalogoRequestError("unavailable"); }
  const errors = { 400: "invalid", 401: "unauthenticated", 403: "forbidden", 404: "not-found", 409: "conflict" } as const;
  if (response.status !== (method === "POST" ? 201 : 200)) {
    throw new CatalogoRequestError(errors[response.status as keyof typeof errors] ?? "unavailable");
  }
  try { return await response.json(); } catch { throw new CatalogoRequestError("unavailable"); }
}
function scoped(item: { empresaId: string; filialId: string }, empresaId: string, filialId: string) {
  return item.empresaId.toLowerCase() === empresaId.toLowerCase() && item.filialId.toLowerCase() === filialId.toLowerCase();
}

export async function salvarProduto(empresaId: string, filialId: string, produtoId: string | null, input: ProdutoInput, request: typeof fetch = fetch): Promise<Produto> {
  const body = normalizeProdutoInput(input, !!produtoId);
  if (!body) throw new CatalogoRequestError("invalid");
  const result = await requestJson(path(empresaId, filialId, "produtos", produtoId ?? undefined), produtoId ? "PATCH" : "POST", body, request);
  if (!isProduto(result) || !scoped(result, empresaId, filialId) || (produtoId && result.id.toLowerCase() !== produtoId.toLowerCase())) throw new CatalogoRequestError("unavailable");
  return result;
}
export async function registrarUnidade(empresaId: string, filialId: string, input: UnidadeInput, request: typeof fetch = fetch): Promise<UnidadeFisica> {
  const body = normalizeUnidadeInput(input);
  if (!body) throw new CatalogoRequestError("invalid");
  const result = await requestJson(path(empresaId, filialId, "unidades-fisicas"), "POST", body, request);
  if (!isUnidadeFisica(result) || !scoped(result, empresaId, filialId) || result.produtoId.toLowerCase() !== input.produtoId.toLowerCase()) throw new CatalogoRequestError("unavailable");
  return result;
}
export async function excluirProduto(empresaId: string, filialId: string, produtoId: string, request: typeof fetch = fetch): Promise<ProdutoExcluido> {
  const result = await requestJson(path(empresaId, filialId, "produtos", produtoId), "DELETE", undefined, request);
  if (!isProdutoExcluido(result) || result.id.toLowerCase() !== produtoId.toLowerCase()) throw new CatalogoRequestError("unavailable");
  return result;
}
export async function listarUnidades(empresaId: string, filialId: string, produtoId: string, pagina: number, signal?: AbortSignal, request: typeof fetch = fetch): Promise<UnidadesPage> {
  if (!isUuid(produtoId)) throw new CatalogoRequestError("invalid");
  const result = await requestJson(`${path(empresaId, filialId, "unidades-fisicas")}?${new URLSearchParams({ produtoId, pagina: String(pagina), limite: "20" })}`, "GET", undefined, request, signal);
  if (!isUnidadesPage(result) || result.pagina !== pagina || result.limite !== 20 ||
    result.itens.some((item) => !scoped(item, empresaId, filialId) || item.produtoId.toLowerCase() !== produtoId.toLowerCase())) throw new CatalogoRequestError("unavailable");
  return result;
}

export async function consultarUnidade(empresaId: string, filialId: string, id: string, signal?: AbortSignal, request: typeof fetch = fetch): Promise<UnidadeFisica> {
  const result = await requestJson(path(empresaId, filialId, "unidades-fisicas", id), "GET", undefined, request, signal);
  if (!isUnidadeFisica(result) || !scoped(result, empresaId, filialId) || result.id.toLowerCase() !== id.toLowerCase()) throw new CatalogoRequestError("unavailable");
  return result;
}

export function catalogoMutationMessage(error: unknown): string {
  if (error instanceof CatalogoRequestError) {
    if (error.kind === "invalid") return "Confira os campos informados e tente novamente.";
    if (error.kind === "forbidden") return "Seu perfil ou a filial selecionada não permite esta operação.";
    if (error.kind === "not-found") return "O registro não está disponível. Atualize a lista e tente novamente.";
    if (error.kind === "conflict") return "Não foi possível concluir o cadastro por conflito de dados. Revise os dados e tente novamente.";
  }
  return "Não foi possível confirmar a operação. Consulte a lista antes de tentar novamente.";
}
