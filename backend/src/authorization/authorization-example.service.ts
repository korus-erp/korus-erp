import { Injectable } from '@nestjs/common';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import type { TenantAuthorizationContext } from './authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from './authorized-transaction-executor.js';

@Injectable()
export class AuthorizationExampleService {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
  ) {}

  async readPersistenceContext(context: TenantAuthorizationContext) {
    const [snapshot] = await this.transactions.read(
      context,
      prismaTransactionOperation(
        (transaction) =>
          transaction.$queryRaw<
            Array<{
              empresa_id: string | null;
              filial_id: string | null;
              access: string | null;
              visible_filial_ids: string[];
              visible_usuario_ids: string[];
            }>
          >`
          SELECT
            NULLIF(current_setting('app.current_empresa_id', true), '') AS empresa_id,
            NULLIF(current_setting('app.current_filial_id', true), '') AS filial_id,
            NULLIF(current_setting('app.current_access', true), '') AS access,
            ARRAY(SELECT id::TEXT FROM public.filiais ORDER BY id) AS visible_filial_ids,
            ARRAY(SELECT id::TEXT FROM public.usuarios ORDER BY id) AS visible_usuario_ids
        `,
      ),
    );
    return {
      ...context,
      persistenceEmpresaId: snapshot?.empresa_id ?? null,
      persistenceFilialId: snapshot?.filial_id ?? null,
      persistenceAccess: snapshot?.access ?? null,
      visibleFilialIds: snapshot?.visible_filial_ids ?? [],
      visibleUsuarioIds: snapshot?.visible_usuario_ids ?? [],
    };
  }
}
