import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { CadastroEmpresa } from '../domain/empresas-administrativas.repository.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuditRepository } from '../../audit/audit.repository.js';
import { PrismaAuditRepositoryFactory } from '../../audit/infrastructure/prisma-audit.repository.js';
import { prismaTransactionOperation } from '../../database/prisma-transaction-executors.js';
import {
  InternalTenantTransactionExecutor,
  type TrustedEmpresaId,
} from '../../database/transaction-executors.js';
import {
  type EmpresaPersistida,
  EmpresasRepository,
  EmpresasTransaction,
  type FilialPersistida,
  type PrimeiraFilialParaCriacao,
} from '../domain/empresas.repository.js';

class PrismaEmpresasTransaction extends EmpresasTransaction {
  constructor(
    private readonly transaction: Prisma.TransactionClient,
    private readonly empresaId: TrustedEmpresaId,
    readonly auditoria: AuditRepository,
  ) {
    super();
  }

  async criarEmpresa(cadastro: CadastroEmpresa): Promise<EmpresaPersistida> {
    const empresa = await this.transaction.empresa.create({
      data: { id: this.empresaId, status: 'ATIVA', ...cadastro },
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
  constructor(
    private readonly transactions: InternalTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    operation: (transaction: EmpresasTransaction) => Promise<T>,
  ): Promise<T> {
    const empresaId = randomUUID() as TrustedEmpresaId;
    return this.transactions.execute(
      empresaId,
      prismaTransactionOperation(async (transaction) => {
        return operation(
          new PrismaEmpresasTransaction(
            transaction,
            empresaId,
            this.audit.forTransaction(transaction),
          ),
        );
      }),
    );
  }
}
