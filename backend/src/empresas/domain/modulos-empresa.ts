import { ApplicationError } from '../../common/errors/application-error.js';

const rotulos = {
  CATALOGO: 'Catálogo',
  ESTOQUE: 'Estoque',
  CLIENTES: 'Clientes',
  VENDAS_CAIXA: 'Vendas e Caixa',
  ORDENS_SERVICO: 'Ordens de Serviço',
  ORCAMENTOS: 'Orçamentos',
  ENCOMENDAS: 'Encomendas',
  ENTREGAS: 'Entregas',
  FISCAL: 'Fiscal',
  WHITE_LABEL: 'White-label',
} as const;

export type CodigoModulo = keyof typeof rotulos;

export type AlteracaoModular = {
  versaoEsperada: bigint;
  alteracoes: Partial<Record<CodigoModulo, boolean>>;
  justificativa: string | null;
};

export type ConfiguracaoModularPersistida = {
  empresaId: string;
  versao: string;
  modulos: Array<{
    codigo: CodigoModulo;
    disponivel: boolean;
    habilitado: boolean;
    dependencias: CodigoModulo[];
    dependentesHabilitados: CodigoModulo[];
  }>;
};

export function validarAlteracaoModular(
  input: Record<string, unknown>,
): AlteracaoModular {
  const { versaoEsperada, alteracoes, justificativa } = input;
  if (
    typeof versaoEsperada !== 'string' ||
    !/^[1-9]\d{0,18}$/.test(versaoEsperada)
  ) {
    throw new ApplicationError('VALIDATION', 'Versão esperada inválida.');
  }
  const versao = BigInt(versaoEsperada);
  if (versao > 9223372036854775807n) {
    throw new ApplicationError('VALIDATION', 'Versão esperada inválida.');
  }
  if (
    !Array.isArray(alteracoes) ||
    alteracoes.length < 1 ||
    alteracoes.length > Object.keys(rotulos).length
  ) {
    throw new ApplicationError(
      'VALIDATION',
      'Informe as alterações dos módulos.',
    );
  }
  const motivo = typeof justificativa === 'string' ? justificativa.trim() : null;
  if (justificativa !== undefined &&
    (!motivo || Array.from(motivo).length > 500 || /\p{Cc}/u.test(motivo))) {
    throw new ApplicationError('VALIDATION', 'Justificativa inválida.');
  }
  const porCodigo: AlteracaoModular['alteracoes'] = {};
  for (const item of alteracoes as unknown[]) {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      Object.keys(item).length !== 2 ||
      !('codigo' in item) ||
      !('habilitado' in item) ||
      typeof item.codigo !== 'string' ||
      !Object.hasOwn(rotulos, item.codigo) ||
      typeof item.habilitado !== 'boolean' ||
      Object.hasOwn(porCodigo, item.codigo)
    ) {
      throw new ApplicationError(
        'VALIDATION',
        'Módulo ou habilitação inválidos.',
      );
    }
    porCodigo[item.codigo as CodigoModulo] = item.habilitado;
  }
  return {
    versaoEsperada: versao,
    alteracoes: porCodigo,
    justificativa: motivo,
  };
}

export function configuracaoModularPublica(
  configuracao: ConfiguracaoModularPersistida,
) {
  const codigos = new Set(configuracao.modulos.map(({ codigo }) => codigo));
  if (
    codigos.size !== Object.keys(rotulos).length ||
    Object.keys(rotulos).some((codigo) => !codigos.has(codigo as CodigoModulo))
  ) {
    throw new ApplicationError(
      'INTERNAL',
      'Catálogo de módulos inconsistente.',
    );
  }
  const habilitados = new Set(
    configuracao.modulos
      .filter((modulo) => modulo.habilitado)
      .map((modulo) => modulo.codigo),
  );
  return {
    empresaId: configuracao.empresaId,
    versao: configuracao.versao,
    modulos: configuracao.modulos.map(
      ({
        codigo,
        disponivel,
        habilitado,
        dependencias,
        dependentesHabilitados,
      }) => ({
        codigo,
        rotulo: rotulos[codigo],
        disponivel,
        habilitado,
        dependencias,
        impedimentosAtivacao: [
          ...(!disponivel ? [{ tipo: 'INDISPONIVEL' as const }] : []),
          ...dependencias
            .filter((requisito) => !habilitados.has(requisito))
            .map((requisito) => ({
              tipo: 'DEPENDENCIA_DESABILITADA' as const,
              codigo: requisito,
            })),
        ],
        impedimentosDesativacao: dependentesHabilitados.map((dependente) => ({
          tipo: 'DEPENDENTE_HABILITADO' as const,
          codigo: dependente,
        })),
      }),
    ),
  };
}
