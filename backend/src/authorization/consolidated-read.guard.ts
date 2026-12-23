import { Reflector } from '@nestjs/core';
import { CONSOLIDATED_READ_POST } from './authorization.metadata.js';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { sessaoInterna, type TrustedEmpresaId } from '../database/transaction-executors.js';
import type { AuthorizationRequest } from './authorization-context.js';
import { AuthorizationRepository } from './authorization.repository.js';

@Injectable()
export class ConsolidatedReadGuard implements CanActivate {
  constructor(private readonly repository: AuthorizationRepository, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthorizationRequest>();
    const consultaPost = request.method === 'POST' &&
      this.reflector.get<boolean>(CONSOLIDATED_READ_POST, context.getHandler()) === true;
    if (!consultaPost && !['GET', 'HEAD'].includes(request.method)) {
      throw new ForbiddenException(
        'O contexto consolidado permite somente leitura.',
      );
    }
    const { usuarioId, perfil, empresaId } = request.identidade;
    if (perfil !== 'ADMINISTRADOR' || !empresaId) {
      throw new ForbiddenException('Contexto consolidado não autorizado.');
    }
    request.authorizationContext = {
      scope: 'CONSOLIDATED',
      [sessaoInterna]: request.identidade[sessaoInterna],
      access: 'READ_ONLY',
      usuarioId,
      perfil,
      empresaId: empresaId as TrustedEmpresaId,
      filialId: null,
      activeFilialIds: await this.repository.filiaisAtivas(empresaId),
      state: {
        usuario: 'ATIVA',
        empresa: 'ATIVA',
        filial: 'SOMENTE_ATIVAS',
      },
    };
    return true;
  }
}
