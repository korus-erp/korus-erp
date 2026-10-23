import { Injectable } from '@nestjs/common';
import {
  InternalTenantTransactionExecutor,
  type TrustedFilialId,
} from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { AuthorizationRepository } from './authorization.repository.js';

@Injectable()
export class PrismaAuthorizationRepository extends AuthorizationRepository {
  constructor(
    private readonly transactions: InternalTenantTransactionExecutor,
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
}
