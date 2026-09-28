import { Injectable } from '@nestjs/common';
import {
  InternalTenantTransactionExecutor,
  type TrustedFilialId,
} from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import type { TenantAuthorizationContext } from './authorization-context.js';
import { AuthorizationRepository } from './authorization.repository.js';
import { AuthorizedTenantTransactionExecutor } from './authorized-transaction-executor.js';

@Injectable()
export class PrismaAuthorizationRepository extends AuthorizationRepository {
  constructor(
    private readonly transactions: InternalTenantTransactionExecutor,
    private readonly authorizedTransactions: AuthorizedTenantTransactionExecutor,
  ) {
    super();
  }

  filialAtiva(
    empresaId: Parameters<AuthorizationRepository['filialAtiva']>[0],
    filialId: string,
  ) {
    return this.transactions.execute(
      empresaId,
      prismaTransactionOperation(async (transaction) =>
        Boolean(
          await transaction.filial.findFirst({
            where: { id: filialId, empresaId, ativa: true },
            select: { id: true },
          }),
        ),
      ),
    );
  }

  filiaisAtivas(
    empresaId: Parameters<AuthorizationRepository['filiaisAtivas']>[0],
  ) {
    return this.transactions.execute(
      empresaId,
      prismaTransactionOperation(async (transaction) => {
        const filiais = await transaction.filial.findMany({
          where: { empresaId, ativa: true },
          select: { id: true },
          orderBy: { id: 'asc' },
        });
        return filiais.map(({ id }) => id as TrustedFilialId);
      }),
    );
  }

  async persistenceContext(context: TenantAuthorizationContext) {
    const [snapshot] = await this.authorizedTransactions.read(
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
      empresaId: snapshot?.empresa_id ?? null,
      filialId: snapshot?.filial_id ?? null,
      access: snapshot?.access ?? null,
      visibleFilialIds: snapshot?.visible_filial_ids ?? [],
      visibleUsuarioIds: snapshot?.visible_usuario_ids ?? [],
    };
  }
}
