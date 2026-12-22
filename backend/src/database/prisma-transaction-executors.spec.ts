import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import {
  type AutorizacaoModular,
  PrismaGlobalTransactionExecutor,
  PrismaInternalTenantTransactionExecutor,
  PrismaTenantTransactionExecutor,
  prismaTransactionOperation,
} from './prisma-transaction-executors.js';
import {
  InvalidAuthorizationContextError,
  InvalidTenantIdError,
  type TrustedFilialId,
  type TrustedEmpresaId,
} from './transaction-executors.js';

const EMPRESA_A = '11111111-1111-4111-8111-111111111111';
const FILIAL_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USUARIO_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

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
    ): Promise<T> => operation(transaction),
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
    const operation = vi.fn(
      async (_tx: Prisma.TransactionClient, modulos: AutorizacaoModular) => {
        await expect(
          modulos.possuiCapacidade('CATALOGO'),
        ).rejects.toBeInstanceOf(InvalidAuthorizationContextError);
        return 'resultado';
      },
    );

    await expect(
      executor.execute(prismaTransactionOperation(operation)),
    ).resolves.toBe('resultado');
    expect(executeTransaction).toHaveBeenCalledOnce();
    expect(operation).toHaveBeenCalledWith(transaction, {
      possuiCapacidade: expect.any(Function),
      exigirCapacidade: expect.any(Function),
    });
  });

  it('aplica o contexto antes de executar a operação tenant-scoped', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ set_config: EMPRESA_A }]);
    const transaction = {
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaInternalTenantTransactionExecutor(database);
    const operation = vi.fn().mockResolvedValue('resultado');

    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(operation),
      ),
    ).resolves.toBe('resultado');

    expect(queryRaw).toHaveBeenCalledOnce();
    expect(queryRaw.mock.calls[0]?.[1]).toBe(EMPRESA_A);
    expect(operation).toHaveBeenCalledWith(transaction, {
      possuiCapacidade: expect.any(Function),
      exigirCapacidade: expect.any(Function),
    });
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      operation.mock.invocationCallOrder[0],
    );
  });

  it('rejeita identificador inválido antes de abrir a transação', () => {
    const transaction = {} as Prisma.TransactionClient;
    const { database, executeTransaction } = databaseDouble(transaction);
    const executor = new PrismaInternalTenantTransactionExecutor(database);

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
    const executor = new PrismaInternalTenantTransactionExecutor(database);
    const operation = vi.fn();

    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(operation),
      ),
    ).rejects.toBe(failure);
    expect(operation).not.toHaveBeenCalled();
  });

  it('propaga filial e impõe transação read-only antes do contexto consolidado', async () => {
    const executeRaw = vi.fn().mockResolvedValue(0);
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ authorized: true }])
      .mockResolvedValueOnce([]);
    const transaction = {
      $executeRaw: executeRaw,
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);
    const operation = vi.fn().mockResolvedValue('resultado');

    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(operation),
        {
          usuarioId: USUARIO_A,
          perfil: 'ADMINISTRADOR',
          filialId: null,
          access: 'READ_ONLY',
        },
      ),
    ).resolves.toBe('resultado');

    expect(executeRaw).toHaveBeenCalledOnce();
    expect(queryRaw.mock.calls[1]?.slice(1)).toEqual([
      USUARIO_A,
      'ADMINISTRADOR',
      EMPRESA_A,
      '',
      'READ_ONLY',
    ]);
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      queryRaw.mock.invocationCallOrder[0],
    );
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      queryRaw.mock.invocationCallOrder[1],
    );
    expect(queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
      operation.mock.invocationCallOrder[0],
    );
  });

  it('impõe transação SQL somente leitura em consulta de filial com autorização READ_WRITE', async () => {
    const executeRaw = vi.fn().mockResolvedValue(0);
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ authorized: true }])
      .mockResolvedValueOnce([]);
    const transaction = {
      $executeRaw: executeRaw,
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const operation = vi.fn().mockResolvedValue('lido');
    const executor = new PrismaTenantTransactionExecutor(database);
    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(operation),
        {
          usuarioId: USUARIO_A,
          perfil: 'ADMINISTRADOR',
          filialId: FILIAL_A as TrustedFilialId,
          access: 'READ_WRITE',
        },
        { readOnly: true },
      ),
    ).resolves.toBe('lido');
    expect(executeRaw).toHaveBeenCalledOnce();
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      queryRaw.mock.invocationCallOrder[0],
    );
    expect(operation).toHaveBeenCalledOnce();
  });

  it('solicita REPEATABLE READ antes do callback sem mudar a autorização de filial', async () => {
    const executeRaw = vi.fn().mockResolvedValue(0);
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ authorized: true }])
      .mockResolvedValueOnce([]);
    const transaction = {
      $executeRaw: executeRaw,
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const { database, executeTransaction } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);
    await executor.execute(
      trustedEmpresaId(EMPRESA_A),
      prismaTransactionOperation(vi.fn().mockResolvedValue('lido')),
      {
        usuarioId: USUARIO_A,
        perfil: 'ADMINISTRADOR',
        filialId: FILIAL_A as TrustedFilialId,
        access: 'READ_WRITE',
      },
      { readOnly: true, consistentSnapshot: true },
    );
    expect(executeTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      queryRaw.mock.invocationCallOrder[0],
    );
  });

  it('propaga a filial de escrita sem marcar a transação como read-only', async () => {
    const executeRaw = vi.fn();
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ authorized: true }])
      .mockResolvedValueOnce([]);
    const transaction = {
      $executeRaw: executeRaw,
      $queryRaw: queryRaw,
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);

    await executor.execute(
      trustedEmpresaId(EMPRESA_A),
      prismaTransactionOperation(vi.fn().mockResolvedValue(undefined)),
      {
        usuarioId: USUARIO_A,
        perfil: 'OPERACIONAL',
        filialId: FILIAL_A as TrustedFilialId,
        access: 'READ_WRITE',
      },
    );

    expect(executeRaw).not.toHaveBeenCalled();
    expect(queryRaw.mock.calls[1]?.slice(1)).toEqual([
      USUARIO_A,
      'OPERACIONAL',
      EMPRESA_A,
      FILIAL_A,
      'READ_WRITE',
    ]);
  });

  it('rejeita contexto cujo estado mudou antes de aplicar o RLS', async () => {
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ authorized: false }]),
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaTenantTransactionExecutor(database);
    const operation = vi.fn();

    await expect(
      executor.execute(
        trustedEmpresaId(EMPRESA_A),
        prismaTransactionOperation(operation),
        {
          usuarioId: USUARIO_A,
          perfil: 'OPERACIONAL',
          filialId: FILIAL_A as TrustedFilialId,
          access: 'READ_WRITE',
        },
      ),
    ).rejects.toBeInstanceOf(InvalidAuthorizationContextError);
    expect(operation).not.toHaveBeenCalled();
  });

  it('preserva o erro original após rollback', async () => {
    const failure = new Error('operation failed');
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ set_config: EMPRESA_A }]),
    } as unknown as Prisma.TransactionClient;
    const { database } = databaseDouble(transaction);
    const executor = new PrismaInternalTenantTransactionExecutor(database);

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
