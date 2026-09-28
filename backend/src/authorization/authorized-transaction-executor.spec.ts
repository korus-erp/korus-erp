import { ForbiddenException } from '@nestjs/common';
import type { TransactionOperation } from '../database/transaction-executors.js';
import { TenantTransactionExecutor } from '../database/transaction-executors.js';
import type {
  ConsolidatedAuthorizationContext,
  FilialAuthorizationContext,
} from './authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from './authorized-transaction-executor.js';

const EMPRESA = '11111111-1111-4111-8111-111111111111';
const FILIAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('executor transacional autorizado', () => {
  const operation = {} as TransactionOperation<string>;
  const execute = vi.fn().mockResolvedValue('resultado');
  const executor = new AuthorizedTenantTransactionExecutor({
    execute,
  } as unknown as TenantTransactionExecutor);
  const filialContext = {
    scope: 'FILIAL',
    access: 'READ_WRITE',
    usuarioId: 'usuario',
    perfil: 'ADMINISTRADOR',
    empresaId: EMPRESA,
    filialId: FILIAL,
    state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
  } as FilialAuthorizationContext;
  const consolidatedContext = {
    scope: 'CONSOLIDATED',
    access: 'READ_ONLY',
    usuarioId: 'usuario',
    perfil: 'ADMINISTRADOR',
    empresaId: EMPRESA,
    filialId: null,
    activeFilialIds: [FILIAL],
    state: {
      usuario: 'ATIVA',
      empresa: 'ATIVA',
      filial: 'SOMENTE_ATIVAS',
    },
  } as unknown as ConsolidatedAuthorizationContext;

  beforeEach(() => execute.mockClear());

  it.each([filialContext, consolidatedContext])(
    'propaga o tenant autorizado em leituras $scope',
    async (context) => {
      await expect(executor.read(context, operation)).resolves.toBe(
        'resultado',
      );
      expect(execute).toHaveBeenCalledWith(EMPRESA, operation, {
        usuarioId: 'usuario',
        perfil: 'ADMINISTRADOR',
        filialId: context.filialId,
        access: context.access,
      });
    },
  );

  it('permite escrita de filial e rejeita escrita consolidada antes da persistência', async () => {
    await expect(executor.write(filialContext, operation)).resolves.toBe(
      'resultado',
    );
    expect(execute).toHaveBeenCalledWith(EMPRESA, operation, {
      usuarioId: 'usuario',
      perfil: 'ADMINISTRADOR',
      filialId: FILIAL,
      access: 'READ_WRITE',
    });
    execute.mockClear();

    expect(() => executor.write(consolidatedContext, operation)).toThrow(
      ForbiddenException,
    );
    expect(execute).not.toHaveBeenCalled();
  });
});
