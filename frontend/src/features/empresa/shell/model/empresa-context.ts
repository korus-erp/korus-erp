import type {
  IdentidadeAutenticada,
  Perfil,
} from "@/features/session/model/session";

export type PerfilEmpresa = Exclude<Perfil, "SUPER_ADMIN">;

export type ContextoFilial =
  | { status: "selecionada"; filialId: string }
  | { status: "nao-selecionada"; filialId: null };

export type ContextoEmpresa = {
  usuarioId: string;
  perfil: PerfilEmpresa;
  empresaId: string;
  filial: ContextoFilial;
};

export function criarContextoEmpresa(
  identidade: IdentidadeAutenticada,
): ContextoEmpresa {
  if (identidade.perfil === "SUPER_ADMIN" || !identidade.empresaId) {
    throw new Error("A identidade não pertence ao ambiente da empresa.");
  }

  return {
    usuarioId: identidade.usuarioId,
    perfil: identidade.perfil,
    empresaId: identidade.empresaId,
    filial: identidade.filialId
      ? { status: "selecionada", filialId: identidade.filialId }
      : { status: "nao-selecionada", filialId: null },
  };
}

export function rotuloDoPerfil(perfil: PerfilEmpresa): string {
  return perfil === "ADMINISTRADOR" ? "Administrador" : "Operacional";
}

export function iniciaisDoPerfil(perfil: PerfilEmpresa): string {
  return perfil === "ADMINISTRADOR" ? "AD" : "OP";
}

export function rotuloDoContextoFilial(filial: ContextoFilial): string {
  return filial.status === "selecionada"
    ? "Filial vinculada"
    : "Filial não selecionada";
}
