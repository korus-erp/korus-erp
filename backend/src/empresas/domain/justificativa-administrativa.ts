import { ApplicationError } from '../../common/errors/application-error.js';

export function validarJustificativaAdministrativa(input: unknown): string {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length !== 1 ||
    !Object.hasOwn(input, 'justificativa')
  ) {
    throw new ApplicationError('VALIDATION', 'Justificativa obrigatória.');
  }
  const justificativa = (input as { justificativa: unknown }).justificativa;
  if (typeof justificativa !== 'string' || !justificativa.trim()) {
    throw new ApplicationError('VALIDATION', 'Justificativa obrigatória.');
  }
  return justificativa.trim();
}
