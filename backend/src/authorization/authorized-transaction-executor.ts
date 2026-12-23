import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  TenantTransactionExecutor,
  sessaoInterna,
  type TransactionOperation,
} from '../database/transaction-executors.js';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
  TenantReadAuthorizationContext,
} from './authorization-context.js';

@Injectable()
export class AuthorizedTenantTransactionExecutor {
  constructor(private readonly transactions: TenantTransactionExecutor) {}

  read<T>(
    context: TenantReadAuthorizationContext,
    operation: TransactionOperation<T>,
    options?: {
      readonly sqlReadOnly?: boolean;
      readonly consistentSnapshot?: boolean;
    },
  ) {
    return this.transactions.execute(
      context.empresaId,
      operation,
      {
        usuarioId: context.usuarioId,
        perfil: context.perfil,
        filialId: context.filialId,
        access: context.access,
        ...(context[sessaoInterna]
          ? { [sessaoInterna]: context[sessaoInterna] }
          : {}),
      },
      options?.sqlReadOnly || options?.consistentSnapshot
        ? {
            ...(options.sqlReadOnly ? { readOnly: true } : {}),
            ...(options.consistentSnapshot ? { consistentSnapshot: true } : {}),
          }
        : undefined,
    );
  }

  write<T>(
    context: TenantAuthorizationContext,
    operation: TransactionOperation<T>,
  ) {
    if (context.access !== 'READ_WRITE') {
      throw new ForbiddenException(
        'O contexto consolidado permite somente leitura.',
      );
    }
    const filialContext = context as FilialAuthorizationContext;
    return this.transactions.execute(filialContext.empresaId, operation, {
      usuarioId: filialContext.usuarioId,
      perfil: filialContext.perfil,
      filialId: filialContext.filialId,
      access: filialContext.access,
      ...(filialContext[sessaoInterna]
        ? {
            [sessaoInterna]: filialContext[sessaoInterna],
            bloquearSessaoAoVerificarCapacidade: true,
          }
        : {}),
    });
  }
}
