import type { TenantAuthorizationContext } from './authorization-context.js';

export abstract class FilialContextRepository {
  abstract listar(
    context: TenantAuthorizationContext,
  ): Promise<Array<{ id: string; nome: string }>>;
}
