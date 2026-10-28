import { Injectable, HttpException } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { SmtpConfigurationRepository, type StoredSmtp, type SmtpTestReservation } from './smtp-configuration.repository.js';

@Injectable()
export class PrismaSmtpConfigurationRepository extends SmtpConfigurationRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) { super(); }

  private async execute<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.transactions.execute(prismaTransactionOperation(operation));
    } catch (error) {
      const code = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2010'
        ? (error.meta?.driverAdapterError as { cause?: { originalCode?: string } } | undefined)?.cause?.originalCode : undefined;
      if (code === 'K0409') throw new ApplicationError('CONFLICT', 'Configuração alterada. Recarregue antes de salvar.');
      if (code === 'K0403') throw new ApplicationError('AUTHORIZATION', 'Acesso administrativo necessário.');
      if (code === 'K0429') throw new HttpException('Limite de testes atingido.', 429);
      throw error;
    }
  }

  read(context?: GlobalAuthorizationContext): Promise<StoredSmtp | null> {
    return this.execute(async (tx) => {
      if (context) {
        await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
        const [row] = await tx.$queryRaw<Array<{ dados: StoredSmtp | null }>>`SELECT public.korus_admin_consultar_smtp() AS dados`;
        return row.dados;
      }
      const [row] = await tx.$queryRaw<Array<{ dados: StoredSmtp | null }>>`SELECT public.korus_smtp_para_envio() AS dados`;
      return row.dados;
    });
  }

  save(context: GlobalAuthorizationContext, dadosCifrados: string, versao: number): Promise<number> {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      const [row] = await tx.$queryRaw<Array<{ versao: number }>>`SELECT public.korus_admin_salvar_smtp(${dadosCifrados}, ${versao}::INTEGER) AS versao`;
      return row.versao;
    });
  }

  reserveTest(context: GlobalAuthorizationContext, versao: number): Promise<SmtpTestReservation> {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      const [row] = await tx.$queryRaw<Array<{ dados: SmtpTestReservation }>>`SELECT public.korus_admin_reservar_teste_smtp(${versao}::INTEGER) AS dados`;
      return row.dados;
    });
  }

  finishTest(context: GlobalAuthorizationContext, tentativaId: string, aceito: boolean): Promise<void> {
    return this.execute(async (tx) => {
      await tx.$queryRaw`SELECT public.korus_admin_contexto(${context.usuarioId}::UUID)::TEXT`;
      await tx.$queryRaw`SELECT public.korus_admin_concluir_teste_smtp(${tentativaId}::UUID, ${aceito}::BOOLEAN)::TEXT`;
    });
  }
}
