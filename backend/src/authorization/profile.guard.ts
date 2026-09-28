import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../auth/session.guard.js';
import type { IdentidadeAutenticada } from '../auth/auth.repository.js';
import { REQUIRED_PROFILES } from './authorization.metadata.js';

@Injectable()
export class ProfileGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const profiles = this.reflector.getAllAndOverride<
      IdentidadeAutenticada['perfil'][]
    >(REQUIRED_PROFILES, [context.getHandler(), context.getClass()]);
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!profiles?.includes(request.identidade.perfil)) {
      throw new ForbiddenException('Perfil sem permissão para esta operação.');
    }
    return true;
  }
}
