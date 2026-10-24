import { isUuid } from "../../model/identifiers.ts";

export type ProdutoCondicao = "NOVO" | "SEMINOVO";

export type Produto = {
  readonly id: string;
  readonly empresaId: string;
  readonly filialId: string;
  readonly categoriaId: string;
  readonly nome: string;
  readonly marca: string | null;
  readonly modelo: string | null;
  readonly cor: string | null;
  readonly armazenamento: string | null;
  readonly condicao: ProdutoCondicao | null;
  readonly bateria: string | null;
  readonly garantia: string | null;
  readonly codigoBarras: string | null;
  readonly precoCusto: string | null;
  readonly precoVenda: string;
  readonly excluidoEm: null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type Categoria = {
  readonly id: string;
  readonly empresaId: string;
  readonly nome: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type ProdutosQuery = {
  readonly filialId: string;
  readonly busca: string;
  readonly categoriaId: string;
  readonly condicao: ProdutoCondicao | "";
  readonly pagina: number;
  readonly limite: number;
};

export type ProdutosPage = {
  readonly itens: readonly Produto[];
  readonly total: number;
  readonly pagina: number;
  readonly limite: number;
};

export type CategoriasPage = {
  readonly itens: readonly Categoria[];
  readonly total: number;
  readonly pagina: number;
  readonly limite: number;
};

function validDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validMoney(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|[1-9]\d{0,8})\.\d{2}$/.test(value);
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export function isProduto(value: unknown): value is Produto {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const produto = value as Record<string, unknown>;
  return typeof produto.id === "string" && isUuid(produto.id) &&
    typeof produto.empresaId === "string" && isUuid(produto.empresaId) &&
    typeof produto.filialId === "string" && isUuid(produto.filialId) &&
    typeof produto.categoriaId === "string" && isUuid(produto.categoriaId) &&
    typeof produto.nome === "string" && !!produto.nome.trim() &&
    nullableText(produto.marca) && nullableText(produto.modelo) &&
    nullableText(produto.cor) && nullableText(produto.armazenamento) &&
    (produto.condicao === null || produto.condicao === "NOVO" ||
      produto.condicao === "SEMINOVO") &&
    nullableText(produto.bateria) && nullableText(produto.garantia) &&
    nullableText(produto.codigoBarras) &&
    (produto.precoCusto === null || validMoney(produto.precoCusto)) &&
    validMoney(produto.precoVenda) && produto.excluidoEm === null &&
    validDate(produto.createdAt) && validDate(produto.updatedAt);
}

export function isCategoria(value: unknown): value is Categoria {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const categoria = value as Record<string, unknown>;
  return typeof categoria.id === "string" && isUuid(categoria.id) &&
    typeof categoria.empresaId === "string" && isUuid(categoria.empresaId) &&
    typeof categoria.nome === "string" && !!categoria.nome.trim() &&
    validDate(categoria.createdAt) && validDate(categoria.updatedAt);
}

function isPage(
  value: unknown,
  itemGuard: (item: unknown) => boolean,
): value is { itens: readonly unknown[]; total: number; pagina: number; limite: number } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const page = value as Record<string, unknown>;
  return Array.isArray(page.itens) && page.itens.every(itemGuard) &&
    Number.isSafeInteger(page.total) && Number(page.total) >= 0 &&
    Number.isSafeInteger(page.pagina) && Number(page.pagina) >= 1 &&
    Number.isSafeInteger(page.limite) && Number(page.limite) >= 1 &&
    Number(page.limite) <= 100;
}

export function isProdutosPage(value: unknown): value is ProdutosPage {
  return isPage(value, isProduto);
}

export function isCategoriasPage(value: unknown): value is CategoriasPage {
  return isPage(value, isCategoria);
}

function positiveInteger(
  value: string | null,
  fallback: number,
  maximum: number,
): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= maximum
    ? parsed
    : fallback;
}

export function readProdutosQuery(
  params: URLSearchParams,
  linkedFilialId?: string,
): ProdutosQuery {
  const requestedFilialId = params.get("filialId") ?? "";
  const categoriaId = params.get("categoriaId") ?? "";
  const condicao = params.get("condicao");
  return {
    filialId: linkedFilialId ?? (isUuid(requestedFilialId) ? requestedFilialId : ""),
    busca: params.get("busca") ?? "",
    categoriaId: isUuid(categoriaId) ? categoriaId : "",
    condicao: condicao === "NOVO" || condicao === "SEMINOVO" ? condicao : "",
    pagina: positiveInteger(params.get("pagina"), 1, 100_000),
    limite: positiveInteger(params.get("limite"), 20, 100),
  };
}

export function produtosSearchParams(query: ProdutosQuery): URLSearchParams {
  const params = produtoApiSearchParams(query);
  if (query.filialId) params.set("filialId", query.filialId);
  return params;
}

export function produtoApiSearchParams(query: ProdutosQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.busca.trim()) params.set("busca", query.busca.trim());
  if (query.categoriaId) params.set("categoriaId", query.categoriaId);
  if (query.condicao) params.set("condicao", query.condicao);
  params.set("pagina", String(query.pagina));
  params.set("limite", String(query.limite));
  return params;
}

export function formatarPreco(value: string): string {
  const [integer = "0", decimals = "00"] = value.split(".");
  return `R$ ${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimals}`;
}

export function rotuloCondicao(value: ProdutoCondicao | null): string {
  if (value === "NOVO") return "Novo";
  if (value === "SEMINOVO") return "Seminovo";
  return "Não informada";
}

export function totalPages(total: number, limite: number): number {
  return Math.ceil(total / limite);
}
