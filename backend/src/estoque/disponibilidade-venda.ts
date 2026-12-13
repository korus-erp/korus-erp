import { ApplicationError } from '../common/errors/application-error.js';

export function filtroVenda(valor: unknown) {
  if (valor === undefined || valor === 'false') return false;
  if (valor === 'true') return true;
  throw new ApplicationError(
    'VALIDATION',
    'Filtro de disponibilidade inválido.',
  );
}
