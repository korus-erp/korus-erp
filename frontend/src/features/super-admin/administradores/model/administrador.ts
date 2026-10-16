import { normalizeAdminEmail, normalizeAdminName } from "../../empresas/model/empresa-cadastro.ts";

export type AdministradorEstado = "PENDENTE_ATIVACAO" | "ATIVA" | "BLOQUEADA" | "DESATIVADA";

export type Administrador = {
  id: string;
  nome: string;
  email: string;
  empresaId: string;
  estado: AdministradorEstado;
  habilitada: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AdministradoresPage = {
  itens: Administrador[];
  total: number;
  pagina: number;
  limite: number;
};

export type CadastroAdministrador = { nome: string; email: string };
export type AdministradorCriado = { id: string; empresaId: string; estado: "PENDENTE_ATIVACAO" };
export type ConviteAdministrativo = {
  estado: "SOLICITADO" | "PROCESSANDO" | "ENVIADO" | "CONSUMIDO" | null;
  podeSolicitar: boolean;
};
export type AlteracaoEstadoConta = { id: string; estado: "ATIVA" | "BLOQUEADA"; habilitada: boolean };
export type ContaStatusAction = "bloquear" | "desbloquear";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function sameUuid(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function normalizeCadastroAdministrador(value: unknown): CadastroAdministrador | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  if (Object.keys(fields).length !== 2 || !Object.hasOwn(fields, "nome") || !Object.hasOwn(fields, "email")) return null;
  const nome = normalizeAdminName(fields.nome);
  const email = normalizeAdminEmail(fields.email);
  return nome && email ? { nome, email } : null;
}

export function isAdministrador(value: unknown): value is Administrador {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return isUuid(item.id) && isUuid(item.empresaId) &&
    typeof item.nome === "string" && typeof item.email === "string" &&
    (item.estado === "PENDENTE_ATIVACAO" || item.estado === "ATIVA" ||
      item.estado === "BLOQUEADA" || item.estado === "DESATIVADA") &&
    typeof item.habilitada === "boolean" &&
    typeof item.createdAt === "string" && !Number.isNaN(Date.parse(item.createdAt)) &&
    typeof item.updatedAt === "string" && !Number.isNaN(Date.parse(item.updatedAt));
}

export function isAdministradoresPage(value: unknown): value is AdministradoresPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const page = value as Record<string, unknown>;
  return Array.isArray(page.itens) && page.itens.every(isAdministrador) &&
    Number.isSafeInteger(page.total) && Number(page.total) >= 0 &&
    Number.isSafeInteger(page.pagina) && Number(page.pagina) >= 1 && Number(page.pagina) <= 100000 &&
    Number.isSafeInteger(page.limite) && Number(page.limite) >= 1 && Number(page.limite) <= 100 &&
    page.itens.length <= Number(page.limite);
}

export function isAdministradorCriado(value: unknown): value is AdministradorCriado {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return isUuid(item.id) && isUuid(item.empresaId) && item.estado === "PENDENTE_ATIVACAO";
}

export function isConviteAdministrativo(value: unknown): value is ConviteAdministrativo {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (item.estado === null || item.estado === "SOLICITADO" || item.estado === "PROCESSANDO" ||
    item.estado === "ENVIADO" || item.estado === "CONSUMIDO") && typeof item.podeSolicitar === "boolean";
}

export function normalizeAccountJustification(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function isAlteracaoEstadoConta(value: unknown): value is AlteracaoEstadoConta {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return isUuid(item.id) && (item.estado === "ATIVA" || item.estado === "BLOQUEADA") &&
    typeof item.habilitada === "boolean";
}
