import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { selecaoUnidades } from '../estoque/composicao-unidades.js';
import { uuid } from './decisao.js';

export type ComandoUsoPeca = {
  chaveIdempotencia: string;
  numeroVersao: number;
  produtoId: string;
  localId: string;
  quantidade: number;
  unidadesIds?: string[];
};

const CAMPOS = [
  'chaveIdempotencia',
  'numeroVersao',
  'produtoId',
  'localId',
  'quantidade',
  'unidadesIds',
] as const;

export function normalizarUsoPeca(input: unknown): ComandoUsoPeca {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((campo) => !CAMPOS.includes(campo as (typeof CAMPOS)[number]))
  )
    throw new ApplicationError('VALIDATION', 'Parâmetros de uso de peça inválidos.');

  const body = input as Record<string, unknown>;
  if (
    typeof body.numeroVersao !== 'number' ||
    !Number.isSafeInteger(body.numeroVersao) ||
    body.numeroVersao < 1 ||
    body.numeroVersao > 2_147_483_647
  )
    throw new ApplicationError('VALIDATION', 'Número da versão inválido.');
  if (
    typeof body.quantidade !== 'number' ||
    !Number.isSafeInteger(body.quantidade) ||
    body.quantidade < 1 ||
    body.quantidade > 2_147_483_647
  )
    throw new ApplicationError('VALIDATION', 'Quantidade inválida.');

  const unidadesIds = selecaoUnidades(body.unidadesIds);
  if (unidadesIds && unidadesIds.length !== body.quantidade)
    throw new ApplicationError(
      'VALIDATION',
      'A quantidade deve corresponder às unidades selecionadas.',
    );
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    numeroVersao: body.numeroVersao,
    produtoId: uuid(body.produtoId, 'Produto'),
    localId: uuid(body.localId, 'Local'),
    quantidade: body.quantidade,
    ...(unidadesIds ? { unidadesIds } : {}),
  };
}

export function hashDoComando(
  filialId: string,
  osId: string,
  comando: ComandoUsoPeca,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        tipo: 'CONSUMO_PECA_OS',
        filialId,
        osId,
        ...comando,
      }),
    )
    .digest('hex');
}
