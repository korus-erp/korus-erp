declare const transactionResultBrand: unique symbol;

export abstract class TransactionOperation<T> {
  protected declare readonly [transactionResultBrand]: T;
}

declare const trustedEmpresaIdBrand: unique symbol;

export type TrustedEmpresaId = string & {
  readonly [trustedEmpresaIdBrand]: true;
};

declare const trustedFilialIdBrand: unique symbol;

export type TrustedFilialId = string & {
  readonly [trustedFilialIdBrand]: true;
};

export type TenantTransactionAuthorization = {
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
  ): Promise<T>;
}

export abstract class InternalTenantTransactionExecutor {
  abstract execute<T>(
    empresaId: TrustedEmpresaId,
    operation: TransactionOperation<T>,
  ): Promise<T>;
}

export class InvalidTenantIdError extends Error {
  constructor() {
    super('O identificador da Empresa deve ser um UUID válido.');
    this.name = 'InvalidTenantIdError';
  }
}

export class InvalidAuthorizationContextError extends Error {
  constructor() {
    super('O contexto de autorização não é mais válido.');
    this.name = 'InvalidAuthorizationContextError';
  }
}
