declare const transactionResultBrand: unique symbol;

export abstract class TransactionOperation<T> {
  protected declare readonly [transactionResultBrand]: T;
}

declare const trustedEmpresaIdBrand: unique symbol;

export type TrustedEmpresaId = string & {
  readonly [trustedEmpresaIdBrand]: true;
};

export abstract class GlobalTransactionExecutor {
  abstract execute<T>(operation: TransactionOperation<T>): Promise<T>;
}

export abstract class TenantTransactionExecutor {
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
