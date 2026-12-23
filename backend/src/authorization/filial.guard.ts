import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type {
  TrustedEmpresaId,
  TrustedFilialId,
} from '../database/transaction-executors.js';
import { isValidUuid, sessaoInterna } from '../database/transaction-executors.js';
import type { AuthorizationRequest } from './authorization-context.js';
import { FILIAL_PARAM } from './authorization.metadata.js';
import { AuthorizationRepository } from './authorization.repository.js';

@Injectable()
export class FilialGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly repository: AuthorizationRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthorizationRequest>();
    const parameter = this.reflector.getAllAndOverride<string>(FILIAL_PARAM, [
      context.getHandler(),
      context.getClass(),
    ]);
    const params = request.params as Record<string, unknown>;
    const requestedFilialId = parameter ? params[parameter] : undefined;
    const { usuarioId, perfil, empresaId, filialId } = request.identidade;
    if (
      typeof requestedFilialId !== 'string' ||
      !isValidUuid(requestedFilialId) ||
      !empresaId ||
      perfil === 'SUPER_ADMIN'
    ) {
      throw new ForbiddenException('Filial fora do escopo autorizado.');
    }
    const authorized =
      perfil === 'OPERACIONAL'
        ? requestedFilialId === filialId
        : await this.repository.filialAtiva(empresaId, requestedFilialId);
    if (!authorized) {
      throw new ForbiddenException('Filial fora do escopo autorizado.');
    }
    request.authorizationContext = {
      scope: 'FILIAL',
      [sessaoInterna]: request.identidade[sessaoInterna],
      access: 'READ_WRITE',
      usuarioId,
      perfil,
      empresaId: empresaId as TrustedEmpresaId,
      filialId: requestedFilialId as TrustedFilialId,
      state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
    };
    return true;
  }
}
