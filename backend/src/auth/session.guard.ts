import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AuthService } from './auth.service.js';
import { SESSION_COOKIE } from './session-cookie.js';
import type { IdentidadeAutenticada } from './auth.repository.js';

export type AuthenticatedRequest = FastifyRequest & {
  cookies: Record<string, string | undefined>;
  identidade: IdentidadeAutenticada;
};

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    request.identidade = await this.auth.validar(
      request.cookies[SESSION_COOKIE],
    );
    return true;
  }
}
