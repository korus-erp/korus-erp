import { ApplicationError } from '../common/errors/application-error.js';

/**
 * Estados e transições da OS aprovados na S04-01 (Documento 02, seção
 * "Consolidação normativa S04-01", OS-D01) e nas invariantes de DC-06
 * (Documento 03). A matriz é a fonte de validação no domínio; a migration
 * reforça as mesmas regras no PostgreSQL.
 */
export type OrdemServicoSituacao =
  | 'RECEBIDA'
  | 'EM_DIAGNOSTICO'
  | 'AGUARDANDO_DECISAO'
  | 'AUTORIZADA'
  | 'EM_EXECUCAO'
  | 'EM_TERCEIRO'
  | 'PRONTA_PARA_RETIRADA'
  | 'RECUSADA_AGUARDANDO_RETIRADA'
  | 'ENCERRADA';

export type OrdemServicoMotivoEncerramento =
  | 'REPARO_REALIZADO'
  | 'ORCAMENTO_RECUSADO';

export type PropostaSituacao =
  | 'RASCUNHO'
  | 'AGUARDANDO_DECISAO'
  | 'AUTORIZADA'
  | 'RECUSADA'
  | 'SUBSTITUIDA';

export type OsCustodiaEventoTipo =
  | 'RECEBIMENTO_FILIAL'
  | 'SAIDA_TERCEIRO'
  | 'RETORNO_FILIAL'
  | 'ENTREGA_CLIENTE';

export const SITUACOES_OS: readonly OrdemServicoSituacao[] = [
  'RECEBIDA',
  'EM_DIAGNOSTICO',
  'AGUARDANDO_DECISAO',
  'AUTORIZADA',
  'EM_EXECUCAO',
  'EM_TERCEIRO',
  'PRONTA_PARA_RETIRADA',
  'RECUSADA_AGUARDANDO_RETIRADA',
  'ENCERRADA',
];

export const MOTIVOS_ENCERRAMENTO: readonly OrdemServicoMotivoEncerramento[] = [
  'REPARO_REALIZADO',
  'ORCAMENTO_RECUSADO',
];

export const SITUACOES_PROPOSTA: readonly PropostaSituacao[] = [
  'RASCUNHO',
  'AGUARDANDO_DECISAO',
  'AUTORIZADA',
  'RECUSADA',
  'SUBSTITUIDA',
];

/** Matriz de transições autorizadas da S04-01 (tabela OS-D01). */
const TRANSICOES: Record<
  OrdemServicoSituacao,
  readonly OrdemServicoSituacao[]
> = {
  RECEBIDA: ['EM_DIAGNOSTICO', 'AGUARDANDO_DECISAO'],
  EM_DIAGNOSTICO: ['AGUARDANDO_DECISAO'],
  AGUARDANDO_DECISAO: ['AUTORIZADA', 'RECUSADA_AGUARDANDO_RETIRADA'],
  AUTORIZADA: ['EM_EXECUCAO', 'EM_TERCEIRO', 'AGUARDANDO_DECISAO'],
  EM_EXECUCAO: ['EM_TERCEIRO', 'PRONTA_PARA_RETIRADA', 'AGUARDANDO_DECISAO'],
  EM_TERCEIRO: ['EM_EXECUCAO'],
  PRONTA_PARA_RETIRADA: ['ENCERRADA'],
  RECUSADA_AGUARDANDO_RETIRADA: ['ENCERRADA'],
  ENCERRADA: [],
};

export function situacaoValida(value: unknown): OrdemServicoSituacao {
  if (
    typeof value !== 'string' ||
    !SITUACOES_OS.includes(value as OrdemServicoSituacao)
  )
    throw new ApplicationError('VALIDATION', 'Situação da OS inválida.');
  return value as OrdemServicoSituacao;
}

export function motivoEncerramentoValido(
  value: unknown,
): OrdemServicoMotivoEncerramento {
  if (
    typeof value !== 'string' ||
    !MOTIVOS_ENCERRAMENTO.includes(value as OrdemServicoMotivoEncerramento)
  )
    throw new ApplicationError('VALIDATION', 'Motivo de encerramento inválido.');
  return value as OrdemServicoMotivoEncerramento;
}

export function propostaSituacaoValida(value: unknown): PropostaSituacao {
  if (
    typeof value !== 'string' ||
    !SITUACOES_PROPOSTA.includes(value as PropostaSituacao)
  )
    throw new ApplicationError('VALIDATION', 'Situação da proposta inválida.');
  return value as PropostaSituacao;
}

export function transicaoValida(
  origem: OrdemServicoSituacao,
  destino: OrdemServicoSituacao,
): boolean {
  return TRANSICOES[origem].includes(destino);
}

export function validarTransicao(
  origem: OrdemServicoSituacao,
  destino: OrdemServicoSituacao,
): void {
  if (!transicaoValida(origem, destino))
    throw new ApplicationError(
      'CONFLICT',
      'Transição de situação da OS não permitida.',
    );
}

/**
 * Situações alcançáveis apenas com decisão da versão vigente em
 * `AGUARDANDO_DECISAO` (autorização explícita registrada na mesma transação).
 */
export function exigeVersaoEmDecisao(
  situacao: OrdemServicoSituacao,
): boolean {
  return situacao === 'AUTORIZADA';
}

/**
 * Situações de execução: só são alcançáveis com versão vigente `AUTORIZADA`
 * (RN-184/RN-185, RNF-101). Invariante do critério de aceite da S04-05.
 */
export function exigeVersaoAutorizada(
  situacao: OrdemServicoSituacao,
): boolean {
  return (
    situacao === 'EM_EXECUCAO' ||
    situacao === 'EM_TERCEIRO' ||
    situacao === 'PRONTA_PARA_RETIRADA'
  );
}
