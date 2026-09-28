import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthorizationRequest } from './authorization-context.js';
import { EMPRESA_PARAM } from './authorization.metadata.js';

@Injectable()
export class EmpresaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthorizationRequest>();
    const parameter = this.reflector.getAllAndOverride<string>(EMPRESA_PARAM, [
      context.getHandler(),
      context.getClass(),
    ]);
    const params = request.params as Record<string, unknown>;
    const requestedEmpresaId = parameter ? params[parameter] : undefined;
    if (
      typeof requestedEmpresaId !== 'string' ||
      requestedEmpresaId !== request.identidade.empresaId
    ) {
      throw new ForbiddenException('Empresa fora do escopo autorizado.');
    }
    return true;
  }
}
