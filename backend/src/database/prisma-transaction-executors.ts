import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import {
  GlobalTransactionExecutor,
  InternalTenantTransactionExecutor,
  InvalidAuthorizationContextError,
  InvalidTenantIdError,
  isValidUuid,
  TenantTransactionExecutor,
  TransactionOperation,
  type TenantTransactionAuthorization,
  type TrustedEmpresaId,
} from './transaction-executors.js';

class PrismaTransactionOperation<T> extends TransactionOperation<T> {
  constructor(
    private readonly operation: (
      transaction: Prisma.TransactionClient,
    ) => Promise<T>,
  ) {
    super();
  }

  execute(transaction: Prisma.TransactionClient): Promise<T> {
    return this.operation(transaction);
  }
}

export function prismaTransactionOperation<T>(
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): TransactionOperation<T> {
  return new PrismaTransactionOperation(operation);
}

function executePrismaOperation<T>(
  operation: TransactionOperation<T>,
  transaction: Prisma.TransactionClient,
): Promise<T> {
  if (!(operation instanceof PrismaTransactionOperation)) {
    throw new TypeError(
      'A operação transacional não pertence ao adaptador Prisma.',
    );
  }
  return operation.execute(transaction);
}

@Injectable()
export class PrismaGlobalTransactionExecutor extends GlobalTransactionExecutor {
  constructor(private readonly database: PrismaService) {
    super();
  }

  execute<T>(operation: TransactionOperation<T>): Promise<T> {
    return this.database.executeTransaction((transaction) =>
      executePrismaOperation(operation, transaction),
    );
  }
}

@Injectable()
export class PrismaTenantTransactionExecutor extends TenantTransactionExecutor {
  constructor(private readonly database: PrismaService) {
    super();
  }

  execute<T>(
    empresaId: TrustedEmpresaId,
    operation: TransactionOperation<T>,
    authorization: TenantTransactionAuthorization,
    options?: {
      readonly readOnly?: boolean;
      readonly consistentSnapshot?: boolean;
    },
  ): Promise<T> {
    if (!isValidUuid(empresaId)) {
      throw new InvalidTenantIdError();
    }

    return this.database.executeTransaction(
      async (transaction) => {
        if (authorization.access === 'READ_ONLY' || options?.readOnly) {
          await transaction.$executeRaw`SET TRANSACTION READ ONLY`;
        }
        const [validation] = await transaction.$queryRaw<
          Array<{ authorized: boolean }>
        >`
        SELECT public.korus_authorization_contexto_valido(
          ${authorization.usuarioId}::UUID,
          ${authorization.perfil}::public.usuario_perfil,
          ${empresaId}::UUID,
          ${authorization.filialId}::UUID,
          ${authorization.access}
        ) AS authorized
      `;
        if (!validation?.authorized) {
          throw new InvalidAuthorizationContextError();
        }
        await transaction.$queryRaw`
        SELECT
          set_config('app.current_usuario_id', ${authorization.usuarioId}, true),
          set_config('app.current_perfil', ${authorization.perfil}, true),
          set_config('app.current_empresa_id', ${empresaId}, true),
          set_config('app.current_filial_id', ${authorization.filialId ?? ''}, true),
          set_config('app.current_access', ${authorization.access}, true)
      `;
        return executePrismaOperation(operation, transaction);
      },
      options?.consistentSnapshot
        ? { isolationLevel: 'RepeatableRead' }
        : undefined,
    );
  }
}

@Injectable()
export class PrismaInternalTenantTransactionExecutor extends InternalTenantTransactionExecutor {
  constructor(private readonly database: PrismaService) {
    super();
  }

  execute<T>(
    empresaId: TrustedEmpresaId,
    operation: TransactionOperation<T>,
  ): Promise<T> {
    if (!isValidUuid(empresaId)) {
      throw new InvalidTenantIdError();
    }

    return this.database.executeTransaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT set_config('app.current_empresa_id', ${empresaId}, true)
      `;
      return executePrismaOperation(operation, transaction);
    });
  }
}
