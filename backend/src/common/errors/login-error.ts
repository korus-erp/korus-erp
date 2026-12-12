import { HttpException } from '@nestjs/common';

export const LOGIN_LIMIT_MESSAGE =
  'Muitas tentativas de acesso. Tente novamente mais tarde.';
export const LOGIN_UNAVAILABLE_MESSAGE =
  'Autenticação temporariamente indisponível. Tente novamente mais tarde.';

export class LoginLimitedException extends HttpException {
  constructor(readonly retryAfter: number) {
    super(LOGIN_LIMIT_MESSAGE, 429);
  }
}
export class LoginUnavailableException extends HttpException {
  readonly retryAfter = 30;
  constructor() {
    super(LOGIN_UNAVAILABLE_MESSAGE, 503);
  }
}
