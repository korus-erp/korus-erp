import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  MEIOS_PAGAMENTO,
  valorMonetario,
  type MeioPagamento,
} from '../caixa/caixa.js';
import { uuid } from './decisao.js';

export type ComandoPagamentoOs = {
  chaveIdempotencia: string;
  caixaId: string;
  numeroVersao: number;
  meio: MeioPagamento;
  valor: string;
};

export function normalizarPagamento(input: unknown): ComandoPagamentoOs {
  const campos = [
    'chaveIdempotencia',
    'caixaId',
    'numeroVersao',
    'meio',
    'valor',
  ];
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !campos.includes(key))
  )
    throw new ApplicationError(
      'VALIDATION',
      'Parâmetros de pagamento inválidos.',
    );
  const body = input as Record<string, unknown>;
  if (
    typeof body.numeroVersao !== 'number' ||
    !Number.isSafeInteger(body.numeroVersao) ||
    body.numeroVersao < 1 ||
    !MEIOS_PAGAMENTO.includes(body.meio as MeioPagamento)
  )
    throw new ApplicationError(
      'VALIDATION',
      'Versão ou meio de pagamento inválido.',
    );
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    caixaId: uuid(body.caixaId, 'Caixa'),
    numeroVersao: body.numeroVersao,
    meio: body.meio as MeioPagamento,
    valor: valorMonetario(body.valor, 'Valor', false).valor,
  };
}

export function hashPagamento(
  filialId: string,
  osId: string,
  comando: ComandoPagamentoOs,
): string {
  return createHash('sha256')
    .update(JSON.stringify({ filialId, osId, ...comando }))
    .digest('hex');
}
