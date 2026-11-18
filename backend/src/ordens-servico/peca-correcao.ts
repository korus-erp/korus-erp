import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { selecaoUnidades } from '../estoque/composicao-unidades.js';
import { uuid } from './decisao.js';

export type ComandoEstornoPeca = {
  chaveIdempotencia: string;
  quantidade: number;
  motivo: string;
  unidadesIds?: string[];
};

export type ComandoConferenciaPeca = {
  chaveIdempotencia: string;
  condicao: 'APTA' | 'INAPTA';
  quantidade: number;
  unidadesIds?: string[];
  localId?: string;
  observacao?: string;
};

function objeto(input: unknown, campos: string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some((campo) => !campos.includes(campo)))
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return input as Record<string, unknown>;
}

function quantidade(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)
    || value < 1 || value > 2_147_483_647)
    throw new ApplicationError('VALIDATION', 'Quantidade inválida.');
  return value;
}

function texto(value: unknown, campo: string): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 500)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return value.trim();
}

function selecao(value: unknown, total: number): string[] | undefined {
  const ids = selecaoUnidades(value);
  if (ids && ids.length !== total)
    throw new ApplicationError('VALIDATION', 'Quantidade e unidades divergem.');
  return ids;
}

export function normalizarEstornoPeca(input: unknown): ComandoEstornoPeca {
  const body = objeto(input, ['chaveIdempotencia', 'quantidade', 'motivo', 'unidadesIds']);
  const total = quantidade(body.quantidade);
  const unidadesIds = selecao(body.unidadesIds, total);
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    quantidade: total,
    motivo: texto(body.motivo, 'Motivo'),
    ...(unidadesIds ? { unidadesIds } : {}),
  };
}

export function normalizarConferenciaPeca(input: unknown): ComandoConferenciaPeca {
  const body = objeto(input, [
    'chaveIdempotencia', 'condicao', 'quantidade', 'unidadesIds', 'localId', 'observacao',
  ]);
  if (body.condicao !== 'APTA' && body.condicao !== 'INAPTA')
    throw new ApplicationError('VALIDATION', 'Condição inválida.');
  const total = quantidade(body.quantidade);
  const unidadesIds = selecao(body.unidadesIds, total);
  if (body.condicao === 'APTA' && body.localId === undefined)
    throw new ApplicationError('VALIDATION', 'Local obrigatório para devolução.');
  if (body.condicao === 'INAPTA' && body.localId !== undefined)
    throw new ApplicationError('VALIDATION', 'Local não se aplica à peça inapta.');
  if (body.condicao === 'INAPTA' && body.observacao === undefined)
    throw new ApplicationError('VALIDATION', 'Justificativa obrigatória para peça inapta.');
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    condicao: body.condicao,
    quantidade: total,
    ...(unidadesIds ? { unidadesIds } : {}),
    ...(body.localId !== undefined ? { localId: uuid(body.localId, 'Local') } : {}),
    ...(body.observacao !== undefined ? { observacao: texto(body.observacao, 'Observação') } : {}),
  };
}

export function hashCorrecaoPeca(
  tipo: 'ESTORNO_PECA_OS' | 'CONFERENCIA_PECA_OS',
  filialId: string,
  osId: string,
  referenciaId: string,
  comando: ComandoEstornoPeca | ComandoConferenciaPeca,
): string {
  return createHash('sha256').update(JSON.stringify({
    tipo, filialId, osId, referenciaId, ...comando,
  })).digest('hex');
}
