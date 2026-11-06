import { Injectable } from '@nestjs/common';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  ApplicationError,
  type ErrorCategory,
} from '../common/errors/application-error.js';
import {
  OperacionaisRepository,
  type CadastroOperacional,
  type Operacional,
} from './operacionais.repository.js';

const select = {
  id: true,
  nome: true,
  email: true,
  empresaId: true,
  filialId: true,
  estado: true,
  habilitada: true,
} as const;

@Injectable()
export class PrismaOperacionaisRepository extends OperacionaisRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
  ) {
    super();
  }

  listar(context: TenantAuthorizationContext, pagina: number, limite: number) {
    return this.transactions.read(
      context,
      prismaTransactionOperation(async (tx) => {
        const where = {
          empresaId: context.empresaId,
          perfil: 'OPERACIONAL' as const,
        };
        const itens = await tx.usuario.findMany({
          where,
          select,
          orderBy: [{ nome: 'asc' }, { id: 'asc' }],
          skip: (pagina - 1) * limite,
          take: limite,
        });
        const total = await tx.usuario.count({ where });
        return { itens: itens as Operacional[], total, pagina, limite };
      }),
    );
  }
  consultar(context: TenantAuthorizationContext, id: string) {
    return this.transactions.read(
      context,
      prismaTransactionOperation(async (tx) => {
        const usuario = await tx.usuario.findFirst({
          where: { id, empresaId: context.empresaId, perfil: 'OPERACIONAL' },
          select,
        });
        if (!usuario)
          throw new ApplicationError('NOT_FOUND', 'Usuário não encontrado.');
        return usuario as Operacional;
      }),
    );
  }
  private async escrever<T>(
    context: TenantAuthorizationContext,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    try {
      return await this.transactions.write(
        context,
        prismaTransactionOperation(operation),
      );
    } catch (error) {
      const adapter =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2010'
          ? (error.meta?.driverAdapterError as
              { cause?: { originalCode?: string; kind?: string } } | undefined)
          : undefined;
      const code =
        adapter?.cause?.kind === 'postgres'
          ? adapter.cause.originalCode
          : undefined;
      const categories: Record<string, ErrorCategory> = {
        K0400: 'VALIDATION',
        K0403: 'AUTHORIZATION',
        K0404: 'NOT_FOUND',
        K0409: 'CONFLICT',
      };
      if (code && categories[code])
        throw new ApplicationError(
          categories[code],
          'Operação de usuário rejeitada.',
        );
      throw error;
    }
  }
  criar(context: TenantAuthorizationContext, cadastro: CadastroOperacional) {
    return this.escrever(context, async (tx) => {
      const [row] = await tx.$queryRaw<
        { dados: Operacional }[]
      >`SELECT public.korus_operacional_criar(${cadastro.nome}, ${cadastro.email}) AS dados`;
      return row.dados;
    });
  }
  editar(
    context: TenantAuthorizationContext,
    id: string,
    cadastro: CadastroOperacional,
  ) {
    return this.escrever(context, async (tx) => {
      const [row] = await tx.$queryRaw<
        { dados: Operacional }[]
      >`SELECT public.korus_operacional_editar(${id}::UUID, ${cadastro.nome}, ${cadastro.email}) AS dados`;
      return row.dados;
    });
  }
  transferir(
    context: TenantAuthorizationContext,
    id: string,
    filialDestinoId: string,
  ) {
    return this.escrever(context, async (tx) => {
      const [row] = await tx.$queryRaw<
        { dados: Operacional }[]
      >`SELECT public.korus_operacional_transferir(${id}::UUID, ${filialDestinoId}::UUID) AS dados`;
      return row.dados;
    });
  }
  solicitarConvite(context: TenantAuthorizationContext, id: string) {
    return this.escrever(context, async (tx) => {
      await tx.$queryRaw`SELECT public.korus_operacional_solicitar_convite(${id}::UUID)::TEXT`;
    });
  }
}
