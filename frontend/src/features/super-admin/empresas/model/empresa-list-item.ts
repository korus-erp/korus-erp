export type EmpresaStatus = "ativa" | "bloqueada";

export type EmpresaListItem = {
  readonly id: string;
  readonly razaoSocial: string;
  readonly nomeFantasia: string;
  readonly cnpj: string;
  readonly totalFiliais: number;
  readonly status: EmpresaStatus;
};

function normalizeSearchTerm(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

export function filterEmpresas(
  empresas: readonly EmpresaListItem[],
  search: string,
) {
  const normalizedSearch = normalizeSearchTerm(search);

  if (!normalizedSearch) {
    return [...empresas];
  }

  return empresas.filter((empresa) =>
    [empresa.nomeFantasia, empresa.razaoSocial, empresa.cnpj].some((value) =>
      normalizeSearchTerm(value).includes(normalizedSearch),
    ),
  );
}

export function paginateEmpresas(
  empresas: readonly EmpresaListItem[],
  page: number,
  pageSize: number,
) {
  const start = (page - 1) * pageSize;

  return empresas.slice(start, start + pageSize);
}

export function getTotalPages(totalItems: number, pageSize: number) {
  return Math.ceil(totalItems / pageSize);
}

export function formatTotalFiliais(total: number) {
  return `${total} ${total === 1 ? "filial" : "filiais"}`;
}
