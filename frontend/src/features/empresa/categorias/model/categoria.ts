import { isUuid } from "../../model/identifiers.ts";

export type Categoria = {
  readonly id: string;
  readonly empresaId: string;
  readonly nome: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type CategoriasPage = {
  readonly itens: readonly Categoria[];
  readonly total: number;
  readonly pagina: number;
  readonly limite: number;
};

export type CategoriasQuery = {
  readonly busca: string;
  readonly pagina: number;
  readonly limite: number;
};

function validDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

export function isCategoria(value: unknown): value is Categoria {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const categoria = value as Record<string, unknown>;
  return typeof categoria.id === "string" && isUuid(categoria.id) &&
    typeof categoria.empresaId === "string" && isUuid(categoria.empresaId) &&
    typeof categoria.nome === "string" && !!categoria.nome.trim() &&
    validDate(categoria.createdAt) && validDate(categoria.updatedAt);
}

export function isCategoriasPage(value: unknown): value is CategoriasPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const page = value as Record<string, unknown>;
  return Array.isArray(page.itens) && page.itens.every(isCategoria) &&
    Number.isSafeInteger(page.total) && Number(page.total) >= 0 &&
    Number.isSafeInteger(page.pagina) && Number(page.pagina) >= 1 &&
    Number.isSafeInteger(page.limite) && Number(page.limite) >= 1 &&
    Number(page.limite) <= 100;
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

export function readCategoriasQuery(params: URLSearchParams): CategoriasQuery {
  return {
    busca: params.get("busca") ?? "",
    pagina: positiveInteger(params.get("pagina"), 1, 100_000),
    limite: positiveInteger(params.get("limite"), 20, 100),
  };
}

export function categoriasSearchParams(query: CategoriasQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.busca.trim()) params.set("busca", query.busca.trim());
  params.set("pagina", String(query.pagina));
  params.set("limite", String(query.limite));
  return params;
}

export function totalPaginasCategorias(total: number, limite: number): number {
  return total > 0 ? Math.ceil(total / limite) : 0;
}

export function normalizeCategoriaInput(value: unknown): { nome: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== "nome") ||
    typeof input.nome !== "string" || !input.nome.trim()) return null;
  return { nome: input.nome.trim() };
}

export function formatarDataCategoria(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(value));
}
