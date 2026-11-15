import { ApplicationError } from '../common/errors/application-error.js';
import { uuid } from './decisao.js';

function objeto(input: unknown, campos: string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((campo) => !campos.includes(campo))
  )
    throw new ApplicationError('VALIDATION', 'Dados da OS inválidos.');
  return input as Record<string, unknown>;
}

function texto(value: unknown, nome: string, limite: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limite)
    throw new ApplicationError('VALIDATION', `${nome} inválido.`);
  return value.trim();
}

export function normalizarConclusao(input: unknown) {
  const dados = objeto(input, [
    'chaveIdempotencia',
    'numeroVersao',
    'resultadoTecnico',
    'condicaoFinal',
  ]);
  if (
    !Number.isSafeInteger(dados.numeroVersao) ||
    (dados.numeroVersao as number) < 1 ||
    (dados.numeroVersao as number) > 2_147_483_647
  )
    throw new ApplicationError('VALIDATION', 'Número da versão inválido.');
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia, 'Chave de idempotência'),
    numeroVersao: dados.numeroVersao as number,
    resultadoTecnico: texto(dados.resultadoTecnico, 'Resultado técnico', 2000),
    condicaoFinal: texto(dados.condicaoFinal, 'Condição final', 2000),
  };
}

export function normalizarRetirada(input: unknown) {
  const dados = objeto(input, ['chaveIdempotencia', 'recebedorIdentificacao']);
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia, 'Chave de idempotência'),
    recebedorIdentificacao: texto(
      dados.recebedorIdentificacao,
      'Identificação do recebedor',
      200,
    ),
  };
}
