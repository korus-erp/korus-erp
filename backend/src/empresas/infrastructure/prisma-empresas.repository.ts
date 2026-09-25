import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { prismaTransactionOperation } from '../../database/prisma-transaction-executors.js';
import { GlobalTransactionExecutor } from '../../database/transaction-executors.js';
import {
  type EmpresaPersistida,
  EmpresasRepository,
  EmpresasTransaction,
  type FilialPersistida,
  type PrimeiraFilialParaCriacao,
} from '../domain/empresas.repository.js';

class PrismaEmpresasTransaction extends EmpresasTransaction {
  constructor(private readonly transaction: Prisma.TransactionClient) {
    super();
  }

  async criarEmpresa(): Promise<EmpresaPersistida> {
    const empresa = await this.transaction.empresa.create({
      data: { status: 'ATIVA' },
      select: { id: true, status: true },
    });
    return { id: empresa.id, status: 'ATIVA' };
  }

  async criarFilial(
    empresaId: string,
    filial: PrimeiraFilialParaCriacao,
  ): Promise<FilialPersistida> {
    const criada = await this.transaction.filial.create({
      data: {
        nome: filial.nome,
        endereco: filial.endereco,
        contato: filial.contato,
        cnpj: filial.cnpj.value,
        empresaId,
        ativa: true,
      },
      select: { id: true, empresaId: true, ativa: true },
    });
    return { id: criada.id, empresaId: criada.empresaId, ativa: true };
  }
}

@Injectable()
export class PrismaEmpresasRepository extends EmpresasRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) {
    super();
  }

  transaction<T>(
    operation: (transaction: EmpresasTransaction) => Promise<T>,
  ): Promise<T> {
    return this.transactions.execute(
      prismaTransactionOperation(async (transaction) => {
        return operation(new PrismaEmpresasTransaction(transaction));
      }),
    );
  }
}
