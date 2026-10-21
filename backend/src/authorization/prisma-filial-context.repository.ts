import { Injectable } from '@nestjs/common';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import type { TenantAuthorizationContext } from './authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from './authorized-transaction-executor.js';
import { FilialContextRepository } from './filial-context.repository.js';

@Injectable()
export class PrismaFilialContextRepository extends FilialContextRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
  ) {
    super();
  }
  listar(context: TenantAuthorizationContext) {
    return this.transactions.read(
      context,
      prismaTransactionOperation((tx) =>
        tx.filial.findMany({
          where: { empresaId: context.empresaId, ativa: true },
          select: { id: true, nome: true },
          orderBy: [{ nome: 'asc' }, { id: 'asc' }],
        }),
      ),
    );
  }
}
