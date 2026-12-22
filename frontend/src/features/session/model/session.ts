export type Perfil = "SUPER_ADMIN" | "ADMINISTRADOR" | "OPERACIONAL";

const codigosModulo = [
  "CATALOGO", "ESTOQUE", "CLIENTES", "VENDAS_CAIXA", "ORDENS_SERVICO",
  "ORCAMENTOS", "ENCOMENDAS", "ENTREGAS", "FISCAL", "WHITE_LABEL",
] as const;

export type CodigoModulo = (typeof codigosModulo)[number];

export function isCodigoModulo(value: unknown): value is CodigoModulo {
  return codigosModulo.some((codigo) => codigo === value);
}

export type IdentidadeAutenticada = {
  usuarioId: string;
  nome?: string;
  perfil: Perfil;
  empresaId: string | null;
  filialId: string | null;
  empresaNomeFantasia?: string;
  capacidades?: readonly CodigoModulo[];
  filiaisAtivas?: readonly { id: string; nome: string }[];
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
  if (identity.nome !== undefined && (typeof identity.nome !== "string" || !identity.nome.trim())) return false;
  if (identity.empresaNomeFantasia !== undefined && (typeof identity.empresaNomeFantasia !== "string" || !identity.empresaNomeFantasia.trim())) return false;
  if (identity.filiaisAtivas !== undefined) {
    if (!Array.isArray(identity.filiaisAtivas)) return false;
    const ids = new Set<string>();
    for (const filial of identity.filiaisAtivas) {
      if (!filial || typeof filial !== "object" || typeof filial.id !== "string" || !filial.id || ids.has(filial.id) || typeof filial.nome !== "string" || !filial.nome.trim()) return false;
      ids.add(filial.id);
    }
  }
  if (identity.capacidades !== undefined) {
    if (!Array.isArray(identity.capacidades) ||
      identity.capacidades.some((codigo: unknown) => !isCodigoModulo(codigo)) ||
      new Set(identity.capacidades).size !== identity.capacidades.length ||
      (identity.perfil === "SUPER_ADMIN" && identity.capacidades.length !== 0)) {
      return false;
    }
  }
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
