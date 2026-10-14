import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import {
  ApplicationError,
  type ErrorCategory,
} from '../common/errors/application-error.js';
import {
  SuperAdminDashboardRepository,
  type SuperAdminDashboardCounts,
} from './super-admin-dashboard.repository.js';

@Injectable()
export class PrismaSuperAdminDashboardRepository extends SuperAdminDashboardRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) {
    super();
  }

  consultar(
    context: GlobalAuthorizationContext,
  ): Promise<SuperAdminDashboardCounts> {
    return this.transactions
      .execute(
        prismaTransactionOperation(async (tx: Prisma.TransactionClient) => {
          await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
          const [row] = await tx.$queryRaw<
            Array<{ dados: SuperAdminDashboardCounts }>
          >`SELECT public.korus_admin_dashboard_indicadores() AS dados`;
          return row.dados;
        }),
      )
      .catch((error: unknown) => {
        const adapter =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2010'
            ? (error.meta?.driverAdapterError as
                { cause?: { originalCode?: string; kind?: string } } | undefined)
            : undefined;
        const code =
          adapter?.cause?.kind === 'postgres'
            ? adapter.cause.originalCode
            : undefined;
        const categories: Record<string, ErrorCategory> = {
          K0403: 'AUTHORIZATION',
        };
        if (code && categories[code])
          throw new ApplicationError(
            categories[code],
            'Acesso administrativo necessário.',
          );
        throw error;
      });
  }
}