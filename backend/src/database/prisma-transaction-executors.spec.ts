import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import {
  PrismaGlobalTransactionExecutor,
  PrismaTenantTransactionExecutor,
  prismaTransactionOperation,
} from './prisma-transaction-executors.js';
import {
  InvalidTenantIdError,
  type TrustedEmpresaId,
} from './transaction-executors.js';

const EMPRESA_A = '11111111-1111-4111-8111-111111111111';

function trustedEmpresaId(value: string): TrustedEmpresaId {
  return value as TrustedEmpresaId;
}

function databaseDouble(transaction: Prisma.TransactionClient): {
  database: PrismaService;
  executeTransaction: ReturnType<typeof vi.fn>;
} {
  const executeTransaction = vi.fn(
    async <T>(
      operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    ): Promise<T> =>
      operation(transaction),
  );
  return {
    database: { executeTransaction } as unknown as PrismaService,
    executeTransaction,
  };
}

describe('executores transacionais Prisma', () => {
  it('delega operações globais sem aplicar contexto de tenant', async () => {
    const transaction = {} as Prisma.TransactionClient;
    const { database, executeTransaction } = databaseDouble(transaction);
    const executor = new PrismaGlobalTransactionExecutor(database);
    const operation = vi.fn().mockResolvedValue('resultado');

    await expect(
      executor.execute(prismaTransactionOperation(operation)),
    ).resolves.toBe('resultado');
    expect(executeTransaction).toHaveBeenCalledOnce();
    expect(operation).toHaveBeenCalledWith(transaction);
  });

  it('aplica o contexto antes de executar a operação tenant-scoped', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ set_config: EMPRESA_A }]);
    const transaction = {
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);
    const operation = vi.fn().mockResolvedValue('resultado');

    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(operation),
      ),
    ).resolves.toBe('resultado');

    expect(queryRaw).toHaveBeenCalledOnce();
    expect(queryRaw.mock.calls[0]?.[1]).toBe(EMPRESA_A);
    expect(operation).toHaveBeenCalledWith(transaction);
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      operation.mock.invocationCallOrder[0],
    );
  });

  it('rejeita identificador inválido antes de abrir a transação', () => {
    const transaction = {} as Prisma.TransactionClient;
    const { database, executeTransaction } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);

    expect(() =>
      executor.execute(
        trustedEmpresaId('empresa-do-cliente'),
        prismaTransactionOperation(vi.fn()),
      ),
    ).toThrow(InvalidTenantIdError);
    expect(executeTransaction).not.toHaveBeenCalled();
  });

  it('não executa a operação quando a configuração do contexto falha', async () => {
    const failure = new Error('context unavailable');
    const transaction = {
      $queryRaw: vi.fn().mockRejectedValue(failure),
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);
    const operation = vi.fn();

    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(operation),
      ),
    ).rejects.toBe(failure);
    expect(operation).not.toHaveBeenCalled();
  });

  it('preserva o erro original após rollback', async () => {
    const failure = new Error('operation failed');
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ set_config: EMPRESA_A }]),
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);

    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(async () => {
          throw failure;
        }),
      ),
    ).rejects.toBe(failure);
  });
});
