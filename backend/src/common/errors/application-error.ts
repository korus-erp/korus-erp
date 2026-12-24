export type ErrorCategory =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'AUTHENTICATION'
  | 'AUTHORIZATION'
  | 'MODULE_DISABLED'
  | 'CONFLICT'
  | 'INTERNAL';

/** Independent of HTTP/ORM. Messages are for developers, never serialized. */
export class ApplicationError extends Error {
  constructor(
    readonly category: ErrorCategory,
    message: string,
  ) {
    super(message);
    this.name = 'ApplicationError';
  }
}

/** Use only with a fixed message intended for the user. */
export class PublicValidationError extends ApplicationError {
  constructor(readonly publicMessage: string) {
    super('VALIDATION', publicMessage);
  }
}

/** O transporte só expõe a posição na proposta e as quantidades conferidas. */
export class SaldoPropostaInsuficienteError extends ApplicationError {
  constructor(
    readonly posicao: number,
    readonly solicitado: number,
    readonly disponivel: number,
  ) {
    super('CONFLICT', 'Saldo insuficiente na conversão.');
  }
}
