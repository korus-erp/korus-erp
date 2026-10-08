export type Perfil = "SUPER_ADMIN" | "ADMINISTRADOR" | "OPERACIONAL";

export type IdentidadeAutenticada = {
  usuarioId: string;
  perfil: Perfil;
  empresaId: string | null;
  filialId: string | null;
};

export type SessionResult =
  | { status: "authenticated"; identity: IdentidadeAutenticada }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "unavailable" };

export type Ambiente = "super-admin" | "empresa";

export function isIdentidadeAutenticada(value: unknown): value is IdentidadeAutenticada {
  if (typeof value !== "object" || value === null) return false;
  const identity = value as Record<string, unknown>;
  if (typeof identity.usuarioId !== "string" || !identity.usuarioId) return false;
  if (identity.perfil === "SUPER_ADMIN") {
    return identity.empresaId === null && identity.filialId === null;
  }
  if (identity.perfil === "ADMINISTRADOR") {
    return typeof identity.empresaId === "string" && !!identity.empresaId &&
      (identity.filialId === null || typeof identity.filialId === "string");
  }
  if (identity.perfil === "OPERACIONAL") {
    return typeof identity.empresaId === "string" && !!identity.empresaId &&
      typeof identity.filialId === "string" && !!identity.filialId;
  }
  return false;
}

export function destinoDoPerfil(perfil: Perfil): string {
  return perfil === "SUPER_ADMIN" ? "/admin/dashboard" : "/app/dashboard";
}

export function autorizaAmbiente(perfil: Perfil, ambiente: Ambiente): boolean {
  return ambiente === "super-admin"
    ? perfil === "SUPER_ADMIN"
    : perfil === "ADMINISTRADOR" || perfil === "OPERACIONAL";
}

export function resolveAccess(
  session: SessionResult,
  ambiente: Ambiente,
): "allowed" | "login" | "redirect" | "denied" | "unavailable" {
  if (session.status === "unauthenticated") return "login";
  if (session.status === "unavailable") return "unavailable";
  if (session.status === "forbidden") return "denied";
  return autorizaAmbiente(session.identity.perfil, ambiente) ? "allowed" : "redirect";
}
