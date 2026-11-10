import { isUuid } from "../../model/identifiers.ts";

export const situacoesOperacional = {
  PENDENTE_ATIVACAO: "Pendente de ativação",
  ATIVA: "Ativa",
  BLOQUEADA: "Bloqueada",
  DESATIVADA: "Desativada",
} as const;
export type SituacaoOperacional = keyof typeof situacoesOperacional;
export type CadastroOperacional = { nome: string; email: string };
export type AcaoAcessoOperacional = "bloquear" | "desbloquear";
export function normalizarJustificativa(
  input: unknown,
): { justificativa: string } | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== 1 ||
    !("justificativa" in input) ||
    typeof input.justificativa !== "string" ||
    !input.justificativa.trim()
  )
    return null;
  return { justificativa: input.justificativa.trim() };
}
export type Operacional = CadastroOperacional & {
  id: string;
  empresaId: string;
  filialId: string;
  estado: SituacaoOperacional;
  habilitada: boolean;
};
export type OperacionaisQuery = {
  busca: string;
  estado: SituacaoOperacional | "";
  pagina: number;
  limite: number;
};
export type OperacionaisPage = {
  itens: Operacional[];
  total: number;
  pagina: number;
  limite: number;
};
export type SelecaoOperacional = { id: string; filialId: string };
export function readSelecaoOperacional(
  params: URLSearchParams,
): SelecaoOperacional | null {
  const id = params.get("usuarioId");
  const filialId = params.get("usuarioFilialId") ?? params.get("filialId");
  return id && filialId && isUuid(id) && isUuid(filialId)
    ? { id, filialId }
    : null;
}

export function isSituacao(value: unknown): value is SituacaoOperacional {
  return (
    typeof value === "string" && Object.hasOwn(situacoesOperacional, value)
  );
}
export function normalizarCadastro(input: unknown): CadastroOperacional | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (
    Object.keys(value).some((key) => !["nome", "email"].includes(key)) ||
    typeof value.nome !== "string" ||
    !value.nome.trim() ||
    value.nome.trim().length > 200 ||
    typeof value.email !== "string" ||
    value.email.length > 254 ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.email.trim())
  )
    return null;
  return { nome: value.nome.trim(), email: value.email.trim() };
}
export function isOperacional(value: unknown): value is Operacional {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    isUuid(item.id) &&
    typeof item.empresaId === "string" &&
    isUuid(item.empresaId) &&
    typeof item.filialId === "string" &&
    isUuid(item.filialId) &&
    typeof item.nome === "string" &&
    !!item.nome.trim() &&
    item.nome.length <= 200 &&
    typeof item.email === "string" &&
    item.email.length <= 254 &&
    isSituacao(item.estado) &&
    typeof item.habilitada === "boolean"
  );
}
export function operacionalPublico(item: Operacional): Operacional {
  return {
    id: item.id,
    nome: item.nome,
    email: item.email,
    empresaId: item.empresaId,
    filialId: item.filialId,
    estado: item.estado,
    habilitada: item.habilitada,
  };
}
export function isOperacionaisPage(value: unknown): value is OperacionaisPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  if (
    !Number.isSafeInteger(p.total) ||
    Number(p.total) < 0 ||
    !Number.isSafeInteger(p.pagina) ||
    Number(p.pagina) < 1 ||
    Number(p.pagina) > 100_000 ||
    !Number.isSafeInteger(p.limite) ||
    Number(p.limite) < 1 ||
    Number(p.limite) > 100 ||
    !Array.isArray(p.itens) ||
    p.itens.length > Number(p.limite) ||
    p.itens.length > Number(p.total) ||
    !p.itens.every(isOperacional)
  )
    return false;
  return new Set(p.itens.map((item) => item.id)).size === p.itens.length;
}
export function readOperacionaisQuery(
  params: URLSearchParams,
): OperacionaisQuery {
  function inteiro(key: string, padrao: number, max: number) {
    const v = params.get(key) ?? "";
    return /^[1-9]\d*$/.test(v) && Number(v) <= max ? Number(v) : padrao;
  }
  const estado = params.get("estado");
  return {
    busca: (params.get("busca") ?? "").trim().slice(0, 254),
    estado: isSituacao(estado) ? estado : "",
    pagina: inteiro("pagina", 1, 100_000),
    limite: inteiro("limite", 20, 100),
  };
}
export function operacionaisSearchParams(
  query: OperacionaisQuery,
): URLSearchParams {
  const p = new URLSearchParams({
    pagina: String(query.pagina),
    limite: String(query.limite),
  });
  if (query.busca.trim()) p.set("busca", query.busca.trim());
  if (query.estado) p.set("estado", query.estado);
  return p;
}
