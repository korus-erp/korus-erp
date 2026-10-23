import type { GlobalAuthorizationContext } from './authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';

export function assertGlobalAuthorization(
  context: GlobalAuthorizationContext,
): void {
  if (
    context?.scope !== 'GLOBAL' ||
    context.perfil !== 'SUPER_ADMIN' ||
    context.state?.usuario !== 'ATIVA' ||
    !isValidUuid(context.usuarioId)
  ) {
    throw new ApplicationError(
      'AUTHORIZATION',
      'Acesso administrativo necessário.',
    );
  }
}
