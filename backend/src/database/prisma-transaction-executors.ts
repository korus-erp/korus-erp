import { Injectable } from '@nestjs/common';
import { ApplicationError } from '../common/errors/application-error.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import {
  GlobalTransactionExecutor,
  InternalTenantTransactionExecutor,
  InvalidAuthorizationContextError,
  InvalidTenantIdError,
  isValidUuid,
  sessaoInterna,
  TenantTransactionExecutor,
  TransactionOperation,
  type TenantTransactionAuthorization,
  type TrustedEmpresaId,
} from './transaction-executors.js';

import type { CodigoModulo } from '../empresas/domain/modulos-empresa.js';

export interface AutorizacaoModular {
  possuiCapacidade(codigo: CodigoModulo): Promise<boolean>;
  exigirCapacidade(codigo: CodigoModulo): Promise<void>;
}

async function negarSemSessao(): Promise<never> {
  throw new InvalidAuthorizationContextError();
}

const semSessao: AutorizacaoModular = {
  possuiCapacidade: negarSemSessao,
  exigirCapacidade: negarSemSessao,
};

class PrismaTransactionOperation<T> extends TransactionOperation<T> {
  constructor(
    private readonly operation: (
      transaction: Prisma.TransactionClient,
      modulos: AutorizacaoModular,
    ) => Promise<T>,
  ) {
    super();
  }

  execute(
    transaction: Prisma.TransactionClient,
    modulos: AutorizacaoModular,
  ): Promise<T> {
    return this.operation(transaction, modulos);
  }
}

export function prismaTransactionOperation<T>(
  operation: (
    transaction: Prisma.TransactionClient,
    modulos: AutorizacaoModular,
  ) => Promise<T>,
): TransactionOperation<T> {
  return new PrismaTransactionOperation(operation);
}

function executePrismaOperation<T>(
  operation: TransactionOperation<T>,
  transaction: Prisma.TransactionClient,
  modulos = semSessao,
): Promise<T> {
  if (!(operation instanceof PrismaTransactionOperation)) {
    throw new TypeError(
      'A operação transacional não pertence ao adaptador Prisma.',
    );
  }
  return operation.execute(transaction, modulos);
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
        const sessaoId = authorization[sessaoInterna];
        const possuiCapacidade = async (codigo: CodigoModulo) => {
          if (!sessaoId) return negarSemSessao();
          const bloquear =
            authorization.bloquearSessaoAoVerificarCapacidade ?? false;
          const [row] = await transaction.$queryRaw<
            { capacidades: string[] | null }[]
          >`
            SELECT public.korus_capacidades_da_sessao(${sessaoId}::UUID, ${bloquear}) AS capacidades
          `;
          if (!row?.capacidades) return negarSemSessao();
          return row.capacidades.includes(codigo);
        };
        return executePrismaOperation(operation, transaction, {
          possuiCapacidade,
          async exigirCapacidade(codigo) {
            if (!(await possuiCapacidade(codigo))) {
              throw new ApplicationError(
                'MODULE_DISABLED',
                'Capacidade ausente na fotografia da sessão.',
              );
            }
          },
        });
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
