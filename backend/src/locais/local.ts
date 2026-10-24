import { selecaoUnidades } from '../estoque/composicao-unidades.js';
import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';

export function objeto(
  input: unknown,
  campos: string[],
): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !campos.includes(key))
  )
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return input as Record<string, unknown>;
}
export function uuid(input: unknown): string {
  if (typeof input !== 'string' || !isValidUuid(input))
    throw new ApplicationError('VALIDATION', 'Identificador inválido.');
  return input.toLowerCase();
}
export function texto(input: unknown, maximo: number): string {
  if (
    typeof input !== 'string' ||
    !input.trim() ||
    Array.from(input.trim()).length > maximo
  )
    throw new ApplicationError('VALIDATION', 'Texto inválido.');
  return input.trim();
}
export function cadastroLocal(input: unknown) {
  const body = objeto(input, ['codigo', 'descricao']);
  const codigo = texto(body.codigo, 30).toUpperCase();
  if (!/^[A-Z0-9_-]+$/.test(codigo) || codigo === 'NAO_ALOCADO')
    throw new ApplicationError('VALIDATION', 'Código inválido ou reservado.');
  return { codigo, descricao: texto(body.descricao, 120) };
}
export function pagina(input: unknown, maximo: number, padrao: number): number {
  if (input === undefined) return padrao;
  if (
    typeof input !== 'string' ||
    !/^[1-9]\d*$/.test(input) ||
    !Number.isSafeInteger(Number(input)) ||
    Number(input) > maximo
  )
    throw new ApplicationError('VALIDATION', 'Paginação inválida.');
  return Number(input);
}
export function transferenciaLocal(input: unknown) {
  const body = objeto(input, [
    'produtoId',
    'origemLocalId',
    'destinoLocalId',
    'quantidade',
    'unidadesIds',
    'observacao',
    'movimentoOriginalId',
    'justificativa',
    'chaveIdempotencia',
  ]);
  const origemLocalId = uuid(body.origemLocalId);
  const destinoLocalId = uuid(body.destinoLocalId);
  if (
    origemLocalId === destinoLocalId ||
    typeof body.quantidade !== 'number' ||
    !Number.isInteger(body.quantidade) ||
    body.quantidade < 1 ||
    body.quantidade > 2147483647
  )
    throw new ApplicationError('VALIDATION', 'Movimentação inválida.');
  const movimentoOriginalId =
    body.movimentoOriginalId === undefined
      ? null
      : uuid(body.movimentoOriginalId);
  const justificativa =
    body.justificativa === undefined ? null : texto(body.justificativa, 500);
  if (Boolean(movimentoOriginalId) !== Boolean(justificativa))
    throw new ApplicationError(
      'VALIDATION',
      'Correção exige movimento e justificativa.',
    );
  return {
    ...(body.unidadesIds === undefined
      ? {}
      : { unidadesIds: selecaoUnidades(body.unidadesIds) }),
    produtoId: uuid(body.produtoId),
    origemLocalId,
    destinoLocalId,
    quantidade: body.quantidade,
    movimentoOriginalId,
    justificativa,
    observacao:
      body.observacao === undefined ? null : texto(body.observacao, 1000),
    chaveIdempotencia: uuid(body.chaveIdempotencia),
  };
}
export type TransferenciaLocal = ReturnType<typeof transferenciaLocal>;
export function hashTransferencia(
  filialId: string,
  comando: TransferenciaLocal,
) {
  return createHash('sha256')
    .update(JSON.stringify({ filialId: uuid(filialId), ...comando }))
    .digest('hex');
}
