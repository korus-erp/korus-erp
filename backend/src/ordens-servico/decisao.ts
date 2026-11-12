import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';

export type DecisaoTipo = 'AUTORIZADA' | 'RECUSADA';

function objeto(input: unknown, campos: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some((campo) => !campos.includes(campo)))
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return input as Record<string, unknown>;
}

export function uuid(input: unknown, campo: string): string {
  if (typeof input !== 'string' || !isValidUuid(input))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return input.toLowerCase();
}

function texto(input: unknown, campo: string, limite: number): string {
  if (typeof input !== 'string' || !input.trim() || input.trim().length > limite)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return input.trim();
}

export function normalizarDecisao(input: unknown, presencial: true): {
  chaveIdempotencia: string; numeroVersao: number; tipo: DecisaoTipo;
  clienteIdentificacao: string; referenciaManifestacao: string;
};
export function normalizarDecisao(input: unknown, presencial: false): {
  chaveIdempotencia: string; numeroVersao: number; tipo: DecisaoTipo;
};
export function normalizarDecisao(input: unknown, presencial: boolean) {
  const body = objeto(input, presencial
    ? ['chaveIdempotencia','numeroVersao','tipo','clienteIdentificacao','referenciaManifestacao']
    : ['chaveIdempotencia','numeroVersao','tipo']);
  if (!Number.isSafeInteger(body.numeroVersao) || (body.numeroVersao as number) < 1
    || (body.numeroVersao as number) > 2_147_483_647)
    throw new ApplicationError('VALIDATION', 'Número da versão inválido.');
  if (body.tipo !== 'AUTORIZADA' && body.tipo !== 'RECUSADA')
    throw new ApplicationError('VALIDATION', 'Decisão inválida.');
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    numeroVersao: body.numeroVersao as number,
    tipo: body.tipo,
    ...(presencial ? {
      clienteIdentificacao: texto(body.clienteIdentificacao, 'Identificação do cliente', 200),
      referenciaManifestacao: texto(body.referenciaManifestacao, 'Referência da manifestação', 1000),
    } : {}),
  };
}

export function normalizarChave(input: unknown): string {
  const body = objeto(input, ['chaveIdempotencia']);
  return uuid(body.chaveIdempotencia, 'Chave de idempotência');
}

/** O token só circula no header; uma URL de API nunca contém seu valor. */
export function hashToken(input: unknown): string {
  if (typeof input !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input))
    throw new ApplicationError('NOT_FOUND', 'Link indisponível.');
  return createHash('sha256').update(input).digest('hex');
}
