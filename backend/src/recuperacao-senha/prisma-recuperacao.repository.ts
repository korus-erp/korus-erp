import { Injectable } from '@nestjs/common';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  RecuperacaoRepository,
  type EntregaRecuperacao,
} from './recuperacao.repository.js';

@Injectable()
export class PrismaRecuperacaoRepository extends RecuperacaoRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) {
    super();
  }
  limitar(chaveHash: string) {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          { permitido: boolean }[]
        >`SELECT public.korus_convite_limitar(${chaveHash}) AS permitido`;
        return row.permitido;
      }),
    );
  }
  solicitar(email: string) {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        await tx.$queryRaw`SELECT public.korus_recuperacao_solicitar(${email})::TEXT`;
      }),
    );
  }
  reservar(tokenHash: string) {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          { dados: EntregaRecuperacao | null }[]
        >`SELECT public.korus_recuperacao_reservar(${tokenHash}) AS dados`;
        return row.dados;
      }),
    );
  }
  concluir(entrega: EntregaRecuperacao, enviado: boolean) {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          { concluido: boolean }[]
        >`SELECT public.korus_recuperacao_concluir(${entrega.usuarioId}::UUID, ${entrega.tentativaId}::UUID, ${enviado}) AS concluido`;
        return row.concluido;
      }),
    );
  }
  redefinir(tokenHash: string, senhaHash: string) {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          { redefinido: boolean }[]
        >`SELECT public.korus_recuperacao_redefinir(${tokenHash}, ${senhaHash}) AS redefinido`;
        return row.redefinido;
      }),
    );
  }
}
