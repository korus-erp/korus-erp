import { campos, inteiro, uuid } from './rascunho.js';
import { PublicValidationError } from '../common/errors/application-error.js';

function motivo(dados: Record<string, unknown>, acao: string) {
  const texto =
    typeof dados.justificativa === 'string'
      ? dados.justificativa.normalize('NFC').trim()
      : '';
  if (
    dados.confirmado !== true ||
    !texto ||
    Array.from(texto).length > 500 ||
    texto.includes('\0')
  )
    throw new PublicValidationError(
      `Confirme o ${acao} e informe uma justificativa de 1 a 500 caracteres.`,
    );
  return texto;
}

export function comandoCancelamento(input: unknown) {
  const dados = campos(input, [
    'versaoEsperada',
    'comercialEsperada',
    'chaveIdempotencia',
    'confirmado',
    'justificativa',
  ]);
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia),
    versaoEsperada: inteiro(dados.versaoEsperada),
    comercialEsperada:
      dados.comercialEsperada === null
        ? null
        : inteiro(dados.comercialEsperada),
    acao: 'CANCELAR',
    justificativa: motivo(dados, 'cancelamento'),
  };
}

export function comandoRevisao(input: unknown, acao: 'INICIAR' | 'DESCARTAR') {
  const descartar = acao === 'DESCARTAR';
  const dados = campos(input, [
    'versaoEsperada',
    'chaveIdempotencia',
    ...(descartar ? ['justificativa', 'confirmado'] : []),
  ]);
  const versaoEsperada = inteiro(dados.versaoEsperada);
  const justificativaDescarte = descartar
    ? motivo(dados, 'descarte')
    : undefined;
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia),
    versaoEsperada,
    acao,
    justificativaDescarte,
  };
}
