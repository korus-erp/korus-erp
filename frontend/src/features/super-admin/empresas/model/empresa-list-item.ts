export type EmpresaStatus = "ATIVA" | "BLOQUEADA";

export type EmpresaListItem = {
  readonly id: string;
  readonly razaoSocial: string;
  readonly nomeFantasia: string;
  readonly cnpj: string;
  readonly status: EmpresaStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type EmpresasQuery = {
  readonly busca: string;
  readonly cnpj: string;
  readonly status: EmpresaStatus | "";
  readonly pagina: number;
  readonly limite: number;
};

export type EmpresasPage = {
  readonly itens: readonly EmpresaListItem[];
  readonly total: number;
  readonly pagina: number;
  readonly limite: number;
};

export const DEFAULT_EMPRESAS_QUERY: EmpresasQuery = {
  busca: "",
  cnpj: "",
  status: "",
  pagina: 1,
  limite: 20,
};

export function readEmpresasQuery(params: URLSearchParams): EmpresasQuery {
  const pagina = Number(params.get("pagina"));
  const limite = Number(params.get("limite"));
  const status = params.get("status");
  return {
    busca: params.get("busca") ?? "",
    cnpj: params.get("cnpj") ?? "",
    status: status === "ATIVA" || status === "BLOQUEADA" ? status : "",
    pagina: Number.isInteger(pagina) && pagina >= 1 && pagina <= 100000 ? pagina : 1,
    limite: Number.isInteger(limite) && limite >= 1 && limite <= 100 ? limite : 20,
  };
}

export function empresasSearchParams(query: EmpresasQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.busca.trim()) params.set("busca", query.busca.trim());
  if (query.cnpj.trim()) params.set("cnpj", query.cnpj.trim());
  if (query.status) params.set("status", query.status);
  params.set("pagina", String(query.pagina));
  params.set("limite", String(query.limite));
  return params;
}

export function getTotalPages(total: number, limite: number): number {
  return Math.ceil(total / limite);
}

export function isEmpresasPage(value: unknown): value is EmpresasPage {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Record<string, unknown>;
  if (!Array.isArray(page.itens) ||
    !Number.isSafeInteger(page.total) || Number(page.total) < 0 ||
    !Number.isSafeInteger(page.pagina) || Number(page.pagina) < 1 ||
    !Number.isSafeInteger(page.limite) || Number(page.limite) < 1 || Number(page.limite) > 100) return false;
  return page.itens.every(isEmpresaListItem);
}

export function isEmpresaListItem(value: unknown): value is EmpresaListItem {
  if (typeof value !== "object" || value === null) return false;
  const empresa = value as Record<string, unknown>;
  return typeof empresa.id === "string" && !!empresa.id &&
    typeof empresa.razaoSocial === "string" &&
    typeof empresa.nomeFantasia === "string" &&
    typeof empresa.cnpj === "string" &&
    (empresa.status === "ATIVA" || empresa.status === "BLOQUEADA") &&
    typeof empresa.createdAt === "string" && !Number.isNaN(Date.parse(empresa.createdAt)) &&
    typeof empresa.updatedAt === "string" && !Number.isNaN(Date.parse(empresa.updatedAt));
}
