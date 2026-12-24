import { campos, inteiro, uuid } from './rascunho.js';
import { PublicValidationError } from '../common/errors/application-error.js';

export function comandoRevisao(input: unknown, acao: 'INICIAR' | 'DESCARTAR') {
  const descartar = acao === 'DESCARTAR';
  const dados = campos(input, [
    'versaoEsperada',
    'chaveIdempotencia',
    ...(descartar ? ['justificativa', 'confirmado'] : []),
  ]);
  const versaoEsperada = inteiro(dados.versaoEsperada);
  const justificativaDescarte =
    typeof dados.justificativa === 'string'
      ? dados.justificativa.normalize('NFC').trim()
      : undefined;
  if (
    descartar &&
    (dados.confirmado !== true ||
      !justificativaDescarte ||
      Array.from(justificativaDescarte).length > 500 ||
      justificativaDescarte.includes('\0'))
  )
    throw new PublicValidationError(
      'Confirme o descarte e informe uma justificativa de 1 a 500 caracteres.',
    );
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia),
    versaoEsperada,
    acao,
    justificativaDescarte,
  };
}
