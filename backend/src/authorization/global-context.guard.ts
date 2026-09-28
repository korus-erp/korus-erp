import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { AuthorizationRequest } from './authorization-context.js';

@Injectable()
export class GlobalContextGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthorizationRequest>();
    const { usuarioId } = request.identidade;
    request.authorizationContext = {
      scope: 'GLOBAL',
      perfil: 'SUPER_ADMIN',
      usuarioId,
      state: { usuario: 'ATIVA', empresa: null, filial: null },
    };
    return true;
  }
}
