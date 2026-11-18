import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';

export type MinhaConta = { nome: string; email: string; pendente: boolean };
type Entrega = { id: string; atual: string; novo: string };

@Injectable()
export class ContaRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) {}
  private consultar<T>(sql: Prisma.Sql) {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<{ valor: T }[]>(sql);
        return row.valor;
      }),
    );
  }
  ler(sessao: string) {
    return this.consultar<MinhaConta | null>(
      Prisma.sql`SELECT public.korus_conta_ler(${sessao}) AS valor`,
    );
  }
  nome(sessao: string, nome: string) {
    return this.consultar<number>(
      Prisma.sql`SELECT public.korus_conta_nome(${sessao},${nome}) AS valor`,
    );
  }
  senha(sessao: string, versao: string, hash: string) {
    return this.consultar<number>(
      Prisma.sql`SELECT public.korus_conta_senha(${sessao},${versao}::uuid,${hash}) AS valor`,
    );
  }
  solicitar(sessao: string, versao: string, novo: string) {
    return this.consultar<number>(
      Prisma.sql`SELECT public.korus_conta_solicitar(${sessao},${versao}::uuid,${novo}) AS valor`,
    );
  }
  confirmar(sessao: string, atual: string, novo: string) {
    return this.consultar<number>(
      Prisma.sql`SELECT public.korus_conta_confirmar(${sessao},${atual},${novo}) AS valor`,
    );
  }
  limitar(chave: string) {
    return this.consultar<boolean>(
      Prisma.sql`SELECT public.korus_convite_limitar(${chave}) AS valor`,
    );
  }
  reservar(atual: string, novo: string) {
    return this.consultar<Entrega | null>(
      Prisma.sql`SELECT public.korus_conta_reservar(${atual},${novo}) AS valor`,
    );
  }
  entregue(id: string) {
    return this.consultar<string>(
      Prisma.sql`SELECT public.korus_conta_entregue(${id}::uuid)::text AS valor`,
    );
  }
}
