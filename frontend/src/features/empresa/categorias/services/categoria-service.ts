import { isUuid } from "../../model/identifiers.ts";
import {
  categoriasSearchParams,
  isCategoria,
  isCategoriasPage,
  normalizeCategoriaInput,
  type Categoria,
  type CategoriasPage,
  type CategoriasQuery,
} from "../model/categoria.ts";

export class CategoriaRequestError extends Error {
  readonly kind:
    | "invalid"
    | "unauthenticated"
    | "forbidden"
    | "not-found"
    | "conflict"
    | "unavailable";

  constructor(kind: CategoriaRequestError["kind"]) {
    super(kind);
    this.name = "CategoriaRequestError";
    this.kind = kind;
  }
}

function fail(status: number): never {
  if (status === 400) throw new CategoriaRequestError("invalid");
  if (status === 401) throw new CategoriaRequestError("unauthenticated");
  if (status === 403) throw new CategoriaRequestError("forbidden");
  if (status === 404) throw new CategoriaRequestError("not-found");
  if (status === 409) throw new CategoriaRequestError("conflict");
  throw new CategoriaRequestError("unavailable");
}

async function requestJson(
  path: string,
  method: "GET" | "POST" | "PATCH",
  expectedStatus: number,
  body: unknown,
  signal: AbortSignal | undefined,
  request: typeof fetch,
): Promise<unknown> {
  let response: Response;
  try {
    response = await request(path, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
      credentials: "same-origin",
      cache: "no-store",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(5_000)])
        : AbortSignal.timeout(5_000),
    });
  } catch {
    throw new CategoriaRequestError("unavailable");
  }
  if (response.status !== expectedStatus) fail(response.status);
  try {
    return await response.json() as unknown;
  } catch {
    throw new CategoriaRequestError("unavailable");
  }
}

function categoriasPath(
  empresaId: string,
  filialId: string | null,
): string {
  const empresa = encodeURIComponent(empresaId);
  return filialId
    ? `/api/empresa/empresas/${empresa}/filiais/${encodeURIComponent(filialId)}/categorias`
    : `/api/empresa/empresas/${empresa}/categorias`;
}

export async function listarCategoriasPage(
  empresaId: string,
  filialId: string | null,
  query: CategoriasQuery,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<CategoriasPage> {
  if (!isUuid(empresaId) || (filialId !== null && !isUuid(filialId))) {
    throw new CategoriaRequestError("invalid");
  }
  const result = await requestJson(
    `${categoriasPath(empresaId, filialId)}?${categoriasSearchParams(query)}`,
    "GET",
    200,
    undefined,
    signal,
    request,
  );
  if (!isCategoriasPage(result) ||
    result.pagina !== query.pagina || result.limite !== query.limite ||
    result.itens.some((categoria) => categoria.empresaId !== empresaId)) {
    throw new CategoriaRequestError("unavailable");
  }
  return result;
}

async function salvarCategoria(
  method: "POST" | "PATCH",
  empresaId: string,
  filialId: string,
  categoriaId: string | null,
  input: { nome: string },
  request: typeof fetch,
): Promise<Categoria> {
  const body = normalizeCategoriaInput(input);
  if (!isUuid(empresaId) || !isUuid(filialId) ||
    (categoriaId !== null && !isUuid(categoriaId)) || !body) {
    throw new CategoriaRequestError("invalid");
  }
  const path = `${categoriasPath(empresaId, filialId)}${
    categoriaId ? `/${encodeURIComponent(categoriaId)}` : ""
  }`;
  const result = await requestJson(
    path,
    method,
    method === "POST" ? 201 : 200,
    body,
    undefined,
    request,
  );
  if (!isCategoria(result) || result.empresaId !== empresaId ||
    (categoriaId !== null && result.id !== categoriaId)) {
    throw new CategoriaRequestError("unavailable");
  }
  return result;
}

export function criarCategoria(
  empresaId: string,
  filialId: string,
  input: { nome: string },
  request: typeof fetch = fetch,
): Promise<Categoria> {
  return salvarCategoria("POST", empresaId, filialId, null, input, request);
}

export function editarCategoria(
  empresaId: string,
  filialId: string,
  categoriaId: string,
  input: { nome: string },
  request: typeof fetch = fetch,
): Promise<Categoria> {
  return salvarCategoria(
    "PATCH",
    empresaId,
    filialId,
    categoriaId,
    input,
    request,
  );
}
