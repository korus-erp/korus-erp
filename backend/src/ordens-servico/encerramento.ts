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
    'garantiaPrazoDias',
  ]);
  if (
    !Number.isSafeInteger(dados.numeroVersao) ||
    (dados.numeroVersao as number) < 1 ||
    (dados.numeroVersao as number) > 2_147_483_647
  )
    throw new ApplicationError('VALIDATION', 'Número da versão inválido.');
  const prazo = dados.garantiaPrazoDias;
  if (prazo !== undefined && (typeof prazo !== 'number' || !Number.isInteger(prazo) || prazo < 1 || prazo > 2_147_483_647))
    throw new ApplicationError('VALIDATION', 'Prazo da garantia inválido.');
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia, 'Chave de idempotência'),
    numeroVersao: dados.numeroVersao as number,
    resultadoTecnico: texto(dados.resultadoTecnico, 'Resultado técnico', 2000),
    condicaoFinal: texto(dados.condicaoFinal, 'Condição final', 2000),
    ...(typeof prazo === 'number' ? { garantiaPrazoDias: prazo } : {}),
  };
}

export function normalizarRetirada(input: unknown) {
  const dados = objeto(input, ['chaveIdempotencia', 'recebedorIdentificacao', 'excecaoFinanceira']);
  const excecao = dados.excecaoFinanceira === undefined ? null : objeto(dados.excecaoFinanceira, ['confirmada', 'justificativa']);
  if (excecao && excecao.confirmada !== true)
    throw new ApplicationError('VALIDATION', 'Confirme a retirada com saldo pendente.');
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia, 'Chave de idempotência'),
    recebedorIdentificacao: texto(
      dados.recebedorIdentificacao,
      'Identificação do recebedor',
      200,
    ),
    ...(excecao ? { excecaoFinanceira: { justificativa: texto(excecao.justificativa, 'Justificativa da retirada', 500) } } : {}),
  };
}
