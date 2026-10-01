export type ErrorCategory =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'AUTHENTICATION'
  | 'AUTHORIZATION'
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
