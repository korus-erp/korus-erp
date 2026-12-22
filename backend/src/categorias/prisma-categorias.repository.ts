import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  CategoriasRepository,
  type Categoria,
  type CategoriasTransaction,
  type BuscaCategorias,
} from './categorias.repository.js';

class PrismaCategoriasTransaction implements CategoriasTransaction {
  readonly auditoria;
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
  }
  criar(nome: string) {
    return this.tx.categoria.create({
      data: { empresaId: this.empresaId, nome },
    });
  }
  async listar(busca: BuscaCategorias) {
    const where: Prisma.CategoriaWhereInput = { empresaId: this.empresaId };
    if (busca.busca) {
      // Prisma LIKE filters otherwise interpret '%' and '_' as wildcards.
      where.nome = {
        contains: busca.busca.replace(/[\\%_]/g, '\\$&'),
        mode: 'insensitive',
      };
    }
    const itens = await this.tx.categoria.findMany({
      where,
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
      skip: (busca.pagina - 1) * busca.limite,
      take: busca.limite,
    });
    const total = await this.tx.categoria.count({ where });
    return { itens, total, pagina: busca.pagina, limite: busca.limite };
  }
  async consultar(id: string, bloquear = false): Promise<Categoria> {
    const categoria = bloquear
      ? (
          await this.tx.$queryRaw<
            Categoria[]
          >`SELECT id, empresa_id AS "empresaId", nome, created_at AS "createdAt", updated_at AS "updatedAt" FROM public.categorias WHERE id = ${id}::UUID AND empresa_id = ${this.empresaId}::UUID FOR UPDATE`
        )[0]
      : await this.tx.categoria.findFirst({
          where: { id, empresaId: this.empresaId },
        });
    if (!categoria)
      throw new ApplicationError('NOT_FOUND', 'Categoria não encontrada.');
    return categoria;
  }
  editar(id: string, nome: string) {
    return this.tx.categoria.update({
      where: { id_empresaId: { id, empresaId: this.empresaId } },
      data: { nome },
    });
  }
}

@Injectable()
export class PrismaCategoriasRepository extends CategoriasRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }
  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: CategoriasTransaction) => Promise<T>,
  ) {
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('CATALOGO');
      if (context.access === 'READ_WRITE')
        await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${context.empresaId}), hashtext('catalogo-categorias'))) AS lock`;
      return operation(
        new PrismaCategoriasTransaction(tx, context.empresaId, this.audit),
      );
    });
    return context.access === 'READ_WRITE'
      ? this.transactions.write(context, op)
      : this.transactions.read(context, op);
  }
}
