import { isCodigoModulo, type CodigoModulo } from "@/features/session/model/session";
import { isUuid } from "@/features/empresa/model/identifiers";

export type Impedimento =
  | { tipo: "INDISPONIVEL" }
  | { tipo: "DEPENDENCIA_DESABILITADA" | "DEPENDENTE_HABILITADO"; codigo: CodigoModulo };

export type ModuloEmpresa = {
  codigo: CodigoModulo;
  rotulo: string;
  disponivel: boolean;
  habilitado: boolean;
  dependencias: CodigoModulo[];
  impedimentosAtivacao: Impedimento[];
  impedimentosDesativacao: Impedimento[];
};

export type ConfiguracaoModular = { empresaId: string; versao: string; modulos: ModuloEmpresa[] };
export type AlteracaoModulo = { codigo: CodigoModulo; habilitado: boolean };
export type RascunhoModular = Partial<Record<CodigoModulo, boolean>>;
export type AlterarModulos = {
  versaoEsperada: string;
  alteracoes: AlteracaoModulo[];
};

function objeto(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function versaoValida(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) &&
    BigInt(value) <= BigInt("9223372036854775807");
}

export function interpretarAlteracao(value: unknown): AlterarModulos | null {
  if (!objeto(value) || Object.keys(value).length !== 2 || !versaoValida(value.versaoEsperada) ||
    !Array.isArray(value.alteracoes) || value.alteracoes.length < 1) return null;
  const alteracoes: AlteracaoModulo[] = [];
  const codigos = new Set<CodigoModulo>();
  for (const item of value.alteracoes as unknown[]) {
    if (!objeto(item) || Object.keys(item).length !== 2 || !isCodigoModulo(item.codigo) ||
      typeof item.habilitado !== "boolean" || codigos.has(item.codigo)) return null;
    codigos.add(item.codigo);
    alteracoes.push({ codigo: item.codigo, habilitado: item.habilitado });
  }
  return { versaoEsperada: value.versaoEsperada, alteracoes };
}

function interpretarImpedimentos(value: unknown): Impedimento[] | null {
  if (!Array.isArray(value)) return null;
  const resultado: Impedimento[] = [];
  for (const item of value as unknown[]) {
    if (!objeto(item)) return null;
    if (item.tipo === "INDISPONIVEL") resultado.push({ tipo: item.tipo });
    else if ((item.tipo === "DEPENDENCIA_DESABILITADA" || item.tipo === "DEPENDENTE_HABILITADO") &&
      isCodigoModulo(item.codigo)) resultado.push({ tipo: item.tipo, codigo: item.codigo });
    else return null;
  }
  return resultado;
}

export function interpretarConfiguracao(value: unknown, empresaId: string): ConfiguracaoModular | null {
  if (!objeto(value) || typeof value.empresaId !== "string" || !isUuid(value.empresaId) || value.empresaId.toLowerCase() !== empresaId.toLowerCase() ||
    !versaoValida(value.versao) || !Array.isArray(value.modulos) || !value.modulos.length) return null;
  const modulos: ModuloEmpresa[] = [];
  const codigos = new Set<CodigoModulo>();
  for (const item of value.modulos as unknown[]) {
    if (!objeto(item) || !isCodigoModulo(item.codigo) || codigos.has(item.codigo) ||
      typeof item.rotulo !== "string" || !item.rotulo.trim() || typeof item.disponivel !== "boolean" ||
      typeof item.habilitado !== "boolean" || !Array.isArray(item.dependencias) ||
      !item.dependencias.every(isCodigoModulo)) return null;
    const impedimentosAtivacao = interpretarImpedimentos(item.impedimentosAtivacao);
    const impedimentosDesativacao = interpretarImpedimentos(item.impedimentosDesativacao);
    if (!impedimentosAtivacao || !impedimentosDesativacao) return null;
    codigos.add(item.codigo);
    modulos.push({
      codigo: item.codigo, rotulo: item.rotulo, disponivel: item.disponivel, habilitado: item.habilitado,
      dependencias: item.dependencias, impedimentosAtivacao, impedimentosDesativacao,
    });
  }
  if (modulos.some((modulo) => modulo.dependencias.some((codigo) => !codigos.has(codigo)))) return null;
  return { empresaId: value.empresaId, versao: value.versao, modulos };
}

export function alteracoesDoLote(modulos: readonly ModuloEmpresa[], rascunho: RascunhoModular): AlteracaoModulo[] {
  return modulos.flatMap(({ codigo, habilitado }) => {
    const proposto = rascunho[codigo];
    return proposto === undefined || proposto === habilitado ? [] : [{ codigo, habilitado: proposto }];
  });
}

export function dependenciasDoLote(modulos: readonly ModuloEmpresa[], rascunho: RascunhoModular) {
  const habilitados = new Set(modulos.filter((modulo) => rascunho[modulo.codigo] ?? modulo.habilitado)
    .map(({ codigo }) => codigo));
  return modulos.filter(({ codigo }) => habilitados.has(codigo)).flatMap((modulo) =>
    modulo.dependencias.filter((codigo) => !habilitados.has(codigo))
      .map((requisito) => ({ dependente: modulo.codigo, requisito })),
  );
}
