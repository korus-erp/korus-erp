import {
  hasOnlySingleParams,
  isUuid,
  relayEmpresaGet,
  validPaginationParams,
} from "../../services/empresa-get-relay.ts";

function invalidRequest(): Promise<Response> {
  return Promise.resolve(Response.json(
    { code: "INVALID_REQUEST" },
    { status: 400, headers: { "Cache-Control": "no-store" } },
  ));
}

function validTextParam(params: URLSearchParams, key: string): boolean {
  const value = params.get(key);
  return value === null || !!value.trim();
}

function validCategoriasQuery(params: URLSearchParams): boolean {
  return hasOnlySingleParams(params, ["busca", "pagina", "limite"]) &&
    validPaginationParams(params) && validTextParam(params, "busca");
}

function validProdutosQuery(params: URLSearchParams): boolean {
  const categoriaId = params.get("categoriaId");
  const condicao = params.get("condicao");
  return hasOnlySingleParams(
    params,
    ["busca", "categoriaId", "condicao", "pagina", "limite"],
  ) && validPaginationParams(params) && validTextParam(params, "busca") &&
    (categoriaId === null || isUuid(categoriaId)) &&
    (condicao === null || condicao === "NOVO" || condicao === "SEMINOVO");
}

export function relayCategorias(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId) || !isUuid(filialId)) return invalidRequest();
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/filiais/${filialId}/categorias`,
    validCategoriasQuery,
    backendRequest,
  );
}

export function relayProdutos(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId) || !isUuid(filialId)) return invalidRequest();
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/filiais/${filialId}/produtos`,
    validProdutosQuery,
    backendRequest,
  );
}
