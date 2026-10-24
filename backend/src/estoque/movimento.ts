import { selecaoUnidades } from '../estoque/composicao-unidades.js';
import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';

export type EstoqueClassificacao = 'PROPRIO_LOJA' | 'PROPRIO_TERCEIRO';
export type MovimentoEstoqueTipo = 'ENTRADA' | 'SAIDA' | 'AJUSTE';
export type MovimentoEstoqueSentido = 'AUMENTO' | 'REDUCAO';

export type ComandoMovimento = {
  unidadesIds?: string[];
  localId: string | null;
  tipo: MovimentoEstoqueTipo;
  sentido: MovimentoEstoqueSentido;
  produtoId: string;
  classificacao: EstoqueClassificacao;
  quantidade: number;
  custoUnitario: string | null;
  origem: string | null;
  destino: string | null;
  justificativa: string | null;
  observacao: string | null;
  operacaoVinculadaId: string | null;
  chaveIdempotencia: string;
};

const CAMPOS_COMANDO = [
  'localId',
  'tipo',
  'sentido',
  'produtoId',
  'classificacao',
  'quantidade',
  'unidadesIds',
  'custoUnitario',
  'origem',
  'destino',
  'justificativa',
  'observacao',
  'operacaoVinculadaId',
  'chaveIdempotencia',
];

const LIMITE_INTEIRO = 2_147_483_647;

function objeto(value: unknown, campos: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((campo) => !campos.includes(campo))
  )
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return value as Record<string, unknown>;
}

function uuid(value: unknown, campo: string): string {
  if (typeof value !== 'string' || !isValidUuid(value))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return value.toLowerCase();
}

function texto(value: unknown, campo: string, maximo: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const normalizado = value.trim();
  if (!normalizado || normalizado.length > maximo)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return normalizado;
}

function inteiroPositivo(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > LIMITE_INTEIRO
  )
    throw new ApplicationError('VALIDATION', 'Quantidade inválida.');
  return value;
}

function valorMonetario(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', 'Custo inválido.');
  const valor = value.trim();
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(valor))
    throw new ApplicationError('VALIDATION', 'Custo inválido.');
  const [inteiro, decimal = ''] = valor.split('.');
  return `${inteiro}.${(decimal + '00').slice(0, 2)}`;
}

export function tipoMovimentoValido(value: unknown): MovimentoEstoqueTipo {
  if (value !== 'ENTRADA' && value !== 'SAIDA' && value !== 'AJUSTE')
    throw new ApplicationError('VALIDATION', 'Tipo de movimento inválido.');
  return value;
}

export function classificacaoValida(value: unknown): EstoqueClassificacao {
  if (value !== 'PROPRIO_LOJA' && value !== 'PROPRIO_TERCEIRO')
    throw new ApplicationError('VALIDATION', 'Classificação inválida.');
  return value;
}

function sentidoDoTipo(
  value: unknown,
  movimento: MovimentoEstoqueTipo,
): MovimentoEstoqueSentido {
  if (movimento === 'AJUSTE') {
    if (value !== 'AUMENTO' && value !== 'REDUCAO')
      throw new ApplicationError(
        'VALIDATION',
        'Sentido obrigatório para ajuste.',
      );
    return value;
  }
  const esperado = movimento === 'ENTRADA' ? 'AUMENTO' : 'REDUCAO';
  if (value !== undefined && value !== esperado)
    throw new ApplicationError('VALIDATION', 'Sentido incompatível.');
  return esperado;
}

export function normalizarComando(input: unknown): ComandoMovimento {
  const body = objeto(input, CAMPOS_COMANDO);
  const movimento = tipoMovimentoValido(body.tipo);
  const sentido = sentidoDoTipo(body.sentido, movimento);
  const produtoId = uuid(body.produtoId, 'Produto');
  const classificacaoMovimento = classificacaoValida(body.classificacao);
  const localId =
    body.localId === undefined ? null : uuid(body.localId, 'Local');
  if ((classificacaoMovimento === 'PROPRIO_LOJA') !== (localId !== null))
    throw new ApplicationError(
      'VALIDATION',
      'Local obrigatório somente para estoque próprio na loja.',
    );
  const quantidade = inteiroPositivo(body.quantidade);
  const chaveIdempotencia = uuid(
    body.chaveIdempotencia,
    'Chave de idempotência',
  );
  const origem = texto(body.origem, 'Origem', 200);
  const destino = texto(body.destino, 'Destino', 200);
  const justificativa = texto(body.justificativa, 'Justificativa', 500);
  const observacao = texto(body.observacao, 'Observação', 1000);
  const custoUnitario = valorMonetario(body.custoUnitario);
  const operacaoVinculadaId =
    body.operacaoVinculadaId === undefined || body.operacaoVinculadaId === null
      ? null
      : uuid(body.operacaoVinculadaId, 'Operação vinculada');

  if (movimento === 'ENTRADA') {
    if (!origem)
      throw new ApplicationError('VALIDATION', 'Origem obrigatória.');
    if (destino)
      throw new ApplicationError(
        'VALIDATION',
        'Destino não se aplica à entrada.',
      );
  }
  if (movimento === 'SAIDA') {
    if (!destino)
      throw new ApplicationError('VALIDATION', 'Destino obrigatório.');
    if (origem)
      throw new ApplicationError('VALIDATION', 'Origem não se aplica à saída.');
  }
  if (movimento === 'AJUSTE' && !justificativa)
    throw new ApplicationError(
      'VALIDATION',
      'Justificativa obrigatória para ajuste.',
    );
  if (custoUnitario !== null && sentido === 'REDUCAO')
    throw new ApplicationError('VALIDATION', 'Custo não se aplica à redução.');

  return {
    ...(body.unidadesIds === undefined
      ? {}
      : { unidadesIds: selecaoUnidades(body.unidadesIds) }),
    tipo: movimento,
    localId,
    sentido,
    produtoId,
    classificacao: classificacaoMovimento,
    quantidade,
    custoUnitario,
    origem,
    destino,
    justificativa,
    observacao,
    operacaoVinculadaId,
    chaveIdempotencia,
  };
}

export function hashDoComando(
  filialId: string,
  comando: ComandoMovimento,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        ...(comando.unidadesIds === undefined
          ? {}
          : { unidadesIds: comando.unidadesIds }),
        filialId: uuid(filialId, 'Filial'),
        tipo: comando.tipo,
        localId: comando.localId,
        sentido: comando.sentido,
        produtoId: comando.produtoId,
        classificacao: comando.classificacao,
        quantidade: comando.quantidade,
        custoUnitario: comando.custoUnitario,
        origem: comando.origem,
        destino: comando.destino,
        justificativa: comando.justificativa,
        observacao: comando.observacao,
        operacaoVinculadaId: comando.operacaoVinculadaId,
      }),
    )
    .digest('hex');
}

export function calcularDisponivelPosterior(
  disponivelAtual: number,
  comando: ComandoMovimento,
): number {
  return comando.sentido === 'AUMENTO'
    ? disponivelAtual + comando.quantidade
    : disponivelAtual - comando.quantidade;
}
