import { Injectable } from '@nestjs/common';
import type { TenantAuthorizationContext } from './authorization-context.js';
import { AuthorizationRepository } from './authorization.repository.js';

@Injectable()
export class AuthorizationExampleService {
  constructor(private readonly repository: AuthorizationRepository) {}

  async readPersistenceContext(context: TenantAuthorizationContext) {
    const snapshot = await this.repository.persistenceContext(context);
    return {
      ...context,
      persistenceEmpresaId: snapshot.empresaId,
      persistenceFilialId: snapshot.filialId,
      persistenceAccess: snapshot.access,
      visibleFilialIds: snapshot.visibleFilialIds,
      visibleUsuarioIds: snapshot.visibleUsuarioIds,
    };
  }
}
