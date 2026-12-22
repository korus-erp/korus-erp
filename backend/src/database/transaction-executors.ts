declare const transactionResultBrand: unique symbol;

export abstract class TransactionOperation<T> {
  declare protected readonly [transactionResultBrand]: T;
}

declare const trustedEmpresaIdBrand: unique symbol;

export type TrustedEmpresaId = string & {
  readonly [trustedEmpresaIdBrand]: true;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

declare const trustedFilialIdBrand: unique symbol;

export type TrustedFilialId = string & {
  readonly [trustedFilialIdBrand]: true;
};

// Internal, non-serializable link derived by the authentication repository.
export const sessaoInterna = Symbol('sessaoInterna');

export type VinculoDeSessao = { readonly [sessaoInterna]?: string };

export type TenantTransactionAuthorization = VinculoDeSessao & {
  readonly bloquearSessaoAoVerificarCapacidade?: boolean;
  usuarioId: string;
  perfil: 'ADMINISTRADOR' | 'OPERACIONAL';
  filialId: TrustedFilialId | null;
  access: 'READ_ONLY' | 'READ_WRITE';
};

export abstract class GlobalTransactionExecutor {
  abstract execute<T>(operation: TransactionOperation<T>): Promise<T>;
}

export abstract class TenantTransactionExecutor {
  abstract execute<T>(
    empresaId: TrustedEmpresaId,
    operation: TransactionOperation<T>,
    authorization: TenantTransactionAuthorization,
    options?: {
      readonly readOnly?: boolean;
      readonly consistentSnapshot?: boolean;
    },
  ): Promise<T>;
}

export abstract class InternalTenantTransactionExecutor {
  abstract execute<T>(
    empresaId: TrustedEmpresaId,
    operation: TransactionOperation<T>,
  ): Promise<T>;
}

export class InvalidTenantIdError extends ApplicationError {
  constructor() {
    super('VALIDATION', 'O identificador da Empresa deve ser um UUID válido.');
    this.name = 'InvalidTenantIdError';
  }
}

export class InvalidAuthorizationContextError extends ApplicationError {
  constructor() {
    super('AUTHORIZATION', 'O contexto de autorização não é mais válido.');
    this.name = 'InvalidAuthorizationContextError';
  }
}
import { ApplicationError } from '../common/errors/application-error.js';
