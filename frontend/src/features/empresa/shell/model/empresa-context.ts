import type {
  IdentidadeAutenticada,
  Perfil,
} from "@/features/session/model/session";

export type PerfilEmpresa = Exclude<Perfil, "SUPER_ADMIN">;

export type ContextoFilial =
  | { status: "selecionada"; filialId: string; nome?: string }
  | { status: "nao-selecionada"; filialId: null };

export type ContextoEmpresa = {
  usuarioId: string;
  perfil: PerfilEmpresa;
  empresaId: string;
  empresaNomeFantasia: string | null;
  filial: ContextoFilial;
};

export function criarContextoEmpresa(
  identidade: IdentidadeAutenticada,
  filialSelecionada?: string,
): ContextoEmpresa {
  if (identidade.perfil === "SUPER_ADMIN" || !identidade.empresaId) {
    throw new Error("A identidade não pertence ao ambiente da empresa.");
  }

  const filialId = identidade.perfil === "OPERACIONAL" || filialSelecionada === undefined
    ? identidade.filialId
    : identidade.filiaisAtivas?.find(filial => filial.id === filialSelecionada)?.id ?? null;
  const filial = identidade.filiaisAtivas?.find(filial => filial.id === filialId);
  return {
    usuarioId: identidade.usuarioId,
    perfil: identidade.perfil,
    empresaId: identidade.empresaId,
    empresaNomeFantasia: identidade.empresaNomeFantasia ?? null,
    filial: filialId
      ? { status: "selecionada", filialId, ...(filial ? { nome: filial.nome } : {}) }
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
