import { RevisarAjusteError } from './revisar-ajuste.js';
import { HttpException } from '@nestjs/common';
import {
  LoginLimitedException,
  LoginUnavailableException,
  LOGIN_LIMIT_MESSAGE,
  LOGIN_UNAVAILABLE_MESSAGE,
} from './login-error.js';
import {
  StorageUnavailableException,
  STORAGE_UNAVAILABLE_MESSAGE,
} from './storage-unavailable.js';
import { ApplicationError, PublicValidationError, SaldoPropostaInsuficienteError, type ErrorCategory } from './application-error.js';
import { SaldoDinheiroInsuficienteError } from './saldo-dinheiro-insuficiente.js';

const statuses: Record<ErrorCategory, number> = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  AUTHENTICATION: 401,
  AUTHORIZATION: 403,
  MODULE_DISABLED: 403,
  CONFLICT: 409,
  INTERNAL: 500,
};

const messages: Record<ErrorCategory, string> = {
  VALIDATION: 'Dados da requisição inválidos.',
  NOT_FOUND: 'Recurso não encontrado.',
  AUTHENTICATION: 'Autenticação necessária ou inválida.',
  AUTHORIZATION: 'Operação não permitida.',
  MODULE_DISABLED: 'Este módulo não está habilitado para a empresa.',
  CONFLICT: 'A operação conflita com o estado atual do recurso.',
  INTERNAL: 'Não foi possível concluir a operação.',
};

export function httpErrorResponse(error: unknown, requestId: string) {
  let code: ErrorCategory = 'INTERNAL';
  let statusCode = 500;
  if (error instanceof ApplicationError) {
    code = error.category;
    statusCode = statuses[code];
  } else if (error instanceof HttpException) {
    const status = error.getStatus();
    // Preserve HTTP semantics (including 413/429/503) without serializing the
    // exception body, which may contain input, infrastructure or credentials.
    if (status >= 400 && status <= 599) statusCode = status;
    if (statusCode < 500) {
      code =
        statusCode === 401
          ? 'AUTHENTICATION'
          : statusCode === 403
            ? 'AUTHORIZATION'
            : statusCode === 404
              ? 'NOT_FOUND'
              : statusCode === 409
                ? 'CONFLICT'
                : 'VALIDATION';
    }
  }
  if (
    error instanceof SaldoPropostaInsuficienteError &&
    [error.posicao, error.solicitado, error.disponivel].every(Number.isSafeInteger)
  ) {
    return {
      statusCode,
      code,
      message: `Item ${error.posicao} sem saldo suficiente. Solicitado ${error.solicitado}, disponível ${error.disponivel}.`,
      requestId,
    };
  }
  return {
    statusCode,
    code: error instanceof SaldoDinheiroInsuficienteError ? 'SALDO_INSUFICIENTE' : code,
    message:
      error instanceof PublicValidationError
        ? error.publicMessage
        : error instanceof LoginLimitedException
        ? LOGIN_LIMIT_MESSAGE
        : error instanceof LoginUnavailableException
          ? LOGIN_UNAVAILABLE_MESSAGE
          : error instanceof StorageUnavailableException
            ? STORAGE_UNAVAILABLE_MESSAGE
            : error instanceof SaldoDinheiroInsuficienteError
              ? 'Saldo em dinheiro insuficiente.'
              : error instanceof RevisarAjusteError
                ? 'Revise o ajuste comercial. O valor supera o subtotal do carrinho.'
                : messages[code],
    requestId,
  };
}
