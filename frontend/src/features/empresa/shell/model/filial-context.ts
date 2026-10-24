import type { PerfilEmpresa } from "./empresa-context.ts";
import { isUuid } from "../../model/identifiers.ts";

export type FilialAtiva = {
  readonly id: string;
  readonly nome: string;
};

export type FilialAuthorizationContext = {
  readonly scope: "FILIAL";
  readonly access: "READ_WRITE";
  readonly usuarioId: string;
  readonly perfil: PerfilEmpresa;
  readonly empresaId: string;
  readonly filialId: string;
  readonly state: {
    readonly usuario: "ATIVA";
    readonly empresa: "ATIVA";
    readonly filial: "ATIVA";
  };
};

export function isFiliaisAtivas(value: unknown): value is readonly FilialAtiva[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  return value.every((filial) => {
    if (!filial || typeof filial !== "object" || Array.isArray(filial)) return false;
    const item = filial as Record<string, unknown>;
    if (typeof item.id !== "string" || !isUuid(item.id) || ids.has(item.id) ||
      typeof item.nome !== "string" || !item.nome.trim()) return false;
    ids.add(item.id);
    return true;
  });
}

export function isFilialAuthorizationContext(
  value: unknown,
): value is FilialAuthorizationContext {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const context = value as Record<string, unknown>;
  if (!context.state || typeof context.state !== "object" || Array.isArray(context.state)) {
    return false;
  }
  const state = context.state as Record<string, unknown>;
  return context.scope === "FILIAL" && context.access === "READ_WRITE" &&
    typeof context.usuarioId === "string" && !!context.usuarioId &&
    (context.perfil === "ADMINISTRADOR" || context.perfil === "OPERACIONAL") &&
    typeof context.empresaId === "string" && isUuid(context.empresaId) &&
    typeof context.filialId === "string" && isUuid(context.filialId) &&
    state.usuario === "ATIVA" && state.empresa === "ATIVA" &&
    state.filial === "ATIVA";
}
