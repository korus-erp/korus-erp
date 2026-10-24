import {
  isProdutosPage,
  produtoApiSearchParams,
  type ProdutosPage,
  type ProdutosQuery,
} from "../model/produto.ts";
import {
  isCategoriasPage,
  type Categoria,
} from "../../categorias/model/categoria.ts";

export class CatalogoRequestError extends Error {
  readonly kind: "unauthenticated" | "forbidden" | "not-found" | "conflict" | "invalid" | "unavailable";

  constructor(kind: CatalogoRequestError["kind"]) {
    super(kind);
    this.name = "CatalogoRequestError";
    this.kind = kind;
  }
}

function classify(response: Response): never {
  if (response.status === 401) throw new CatalogoRequestError("unauthenticated");
  if (response.status === 403 || response.status === 404) {
    throw new CatalogoRequestError("forbidden");
  }
  if (response.status === 400) throw new CatalogoRequestError("invalid");
  throw new CatalogoRequestError("unavailable");
}

async function requestJson(
  path: string,
  signal: AbortSignal | undefined,
  request: typeof fetch,
): Promise<unknown> {
  let response: Response;
  try {
    response = await request(path, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(5_000)])
        : AbortSignal.timeout(5_000),
    });
  } catch {
    throw new CatalogoRequestError("unavailable");
  }
  if (!response.ok) classify(response);
  try {
    return await response.json();
  } catch {
    throw new CatalogoRequestError("unavailable");
  }
}

export async function listarProdutos(
  empresaId: string,
  query: ProdutosQuery,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<ProdutosPage> {
  const params = produtoApiSearchParams(query);
  const value = await requestJson(
    `/api/empresa/empresas/${encodeURIComponent(empresaId)}/filiais/${encodeURIComponent(query.filialId)}/produtos?${params}`,
    signal,
    request,
  );
  if (!isProdutosPage(value)) throw new CatalogoRequestError("unavailable");
  return value;
}

export async function listarCategorias(
  empresaId: string,
  filialId: string,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<readonly Categoria[]> {
  const categorias: Categoria[] = [];
  let pagina = 1;
  let total = 0;
  do {
    const value = await requestJson(
      `/api/empresa/empresas/${encodeURIComponent(empresaId)}/filiais/${encodeURIComponent(filialId)}/categorias?pagina=${pagina}&limite=100`,
      signal,
      request,
    );
    if (!isCategoriasPage(value)) throw new CatalogoRequestError("unavailable");
    categorias.push(...value.itens);
    total = value.total;
    pagina += 1;
    if (value.itens.length === 0 && categorias.length < total) {
      throw new CatalogoRequestError("unavailable");
    }
  } while (categorias.length < total);
  return categorias;
}
