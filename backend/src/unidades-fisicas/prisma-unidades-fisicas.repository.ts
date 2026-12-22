import {
  locaisDisponiveis,
  paginaDisponivel,
} from '../estoque/prisma-disponibilidade-venda.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  UnidadesFisicasRepository,
  type BuscaUnidadesFisicas,
  type UnidadeFisica,
  type UnidadesFisicasTransaction,
} from './unidades-fisicas.repository.js';

const identificadores = {
  select: { imei: true },
  orderBy: { imei: 'asc' as const },
};

function contrato(
  unidade: Prisma.UnidadeFisicaGetPayload<{
    include: { identificadores: typeof identificadores };
  }>,
): UnidadeFisica {
  return {
    conferida: unidade.conferida,
    classificacaoAtual: unidade.classificacaoAtual,
    localAtualId: unidade.localAtualId,
    id: unidade.id,
    empresaId: unidade.empresaId,
    filialId: unidade.filialId,
    produtoId: unidade.produtoId,
    createdAt: unidade.createdAt,
    imeis: unidade.identificadores.map((item) => item.imei),
  };
}

/** Apenas infraestrutura: compor com o mesmo cliente/contexto da transação externa. */
export class PrismaUnidadesFisicasTransaction implements UnidadesFisicasTransaction {
  readonly auditoria;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
  }

  async validarProduto(produtoId: string) {
    // Mesma ordem de bloqueio usada pela exclusão lógica do catálogo.
    const produtos = await this.tx.$queryRaw<
      Array<{ id: string; controle_estoque: string }>
    >`
      SELECT id, controle_estoque FROM public.produtos
      WHERE id = ${produtoId}::UUID AND empresa_id = ${this.empresaId}::UUID
        AND filial_id = ${this.filialId}::UUID AND excluido_em IS NULL
      FOR UPDATE
    `;
    if (produtos.length === 0)
      throw new ApplicationError('NOT_FOUND', 'Produto não encontrado.');
    if (produtos[0].controle_estoque !== 'UNIDADES')
      throw new ApplicationError(
        'CONFLICT',
        'Produto não permite controle por unidades.',
      );
  }

  async criar(produtoId: string, imeis: string[]) {
    const unidade = await this.tx.unidadeFisica.create({
      data: { empresaId: this.empresaId, filialId: this.filialId, produtoId },
    });
    if (imeis.length > 0) {
      const inseridos = await this.tx.identificadorImei.createMany({
        data: [...imeis].sort().map((imei) => ({
          imei,
          unidadeId: unidade.id,
          empresaId: this.empresaId,
          filialId: this.filialId,
        })),
        skipDuplicates: true,
      });
      // A PK global decide também sob concorrência; nenhuma consulta fora do tenant.
      // Propagar o conflito reverte a unidade e todos os identificadores inseridos.
      if (inseridos.count !== imeis.length)
        throw new ApplicationError(
          'CONFLICT',
          'Não foi possível registrar os identificadores.',
        );
    }
    return this.consultar(unidade.id);
  }

  async consultar(id: string) {
    const unidade = await this.tx.unidadeFisica.findFirst({
      where: { id, empresaId: this.empresaId, filialId: this.filialId },
      include: { identificadores },
    });
    if (!unidade)
      throw new ApplicationError('NOT_FOUND', 'Unidade física não encontrada.');
    return contrato(unidade);
  }

  async listar(busca: BuscaUnidadesFisicas) {
    if (busca.paraVenda) {
      return paginaDisponivel<
        Pick<UnidadeFisica, 'id' | 'produtoId' | 'localAtualId' | 'imeis'>
      >(
        this.tx,
        busca,
        Prisma.sql`
        SELECT u.id,u.produto_id AS "produtoId",u.local_atual_id AS "localAtualId",
          COALESCE(ARRAY(
            SELECT i.imei FROM public.identificadores_imei i
            WHERE i.unidade_id=u.id
              AND i.empresa_id=${this.empresaId}::uuid
              AND i.filial_id=${this.filialId}::uuid
            ORDER BY i.imei ASC
          ), ARRAY[]::text[]) AS imeis
          FROM public.unidades_fisicas u
          JOIN (${locaisDisponiveis(this.empresaId, this.filialId)}) d
            ON d.produto_id=u.produto_id AND d.local_id=u.local_atual_id
          WHERE u.empresa_id=${this.empresaId}::uuid
            AND u.filial_id=${this.filialId}::uuid
            AND NOT EXISTS (SELECT FROM public.reservas_venda r WHERE r.unidade_id=u.id AND r.estado='ATIVA')
            AND d.controle_estoque='UNIDADES' AND u.conferida AND u.classificacao_atual='PROPRIO_LOJA'
          ${busca.produtoId ? Prisma.sql`AND u.produto_id=${busca.produtoId}::uuid` : Prisma.empty}
          ${
            busca.imei
              ? Prisma.sql`AND EXISTS (SELECT 1 FROM public.identificadores_imei i
            WHERE i.unidade_id=u.id
              AND i.empresa_id=${this.empresaId}::uuid
              AND i.filial_id=${this.filialId}::uuid
              AND i.imei=${busca.imei})`
              : Prisma.empty
          }
      `,
        Prisma.sql`id`,
      );
    }
    const where = {
      empresaId: this.empresaId,
      filialId: this.filialId,
      ...(busca.produtoId ? { produtoId: busca.produtoId } : {}),
    };
    const itens = await this.tx.unidadeFisica.findMany({
      where,
      include: {
        identificadores,
        reservas: { where: { estado: 'ATIVA' }, select: { id: true } },
      },
      orderBy: { id: 'asc' },
      skip: (busca.pagina - 1) * busca.limite,
      take: busca.limite,
    });
    const total = await this.tx.unidadeFisica.count({ where });
    return {
      itens: itens.map((u) => ({
        ...contrato(u),
        ...(u.reservas.length ? { reservada: true } : {}),
      })),
      total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }
}

@Injectable()
export class PrismaUnidadesFisicasRepository extends UnidadesFisicasRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: UnidadesFisicasTransaction) => Promise<T>,
    paraVenda = false,
  ) {
    if (context.scope !== 'FILIAL')
      throw new ApplicationError(
        'AUTHORIZATION',
        'A operação exige contexto de filial autorizado.',
      );
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('ESTOQUE');
      if (paraVenda) await modulos.exigirCapacidade('VENDAS_CAIXA');
      return operation(
        new PrismaUnidadesFisicasTransaction(
          tx,
          context.empresaId,
          context.filialId,
          this.audit,
        ),
      );
    });
    return context.access === 'READ_WRITE'
      ? this.transactions.write(context, op)
      : this.transactions.read(context, op);
  }
}
