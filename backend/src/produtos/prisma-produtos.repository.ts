import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  ProdutosRepository,
  type AlteracaoProduto,
  type BuscaProdutos,
  type NovoProduto,
  type Produto,
  type ProdutosTransaction,
} from './produtos.repository.js';

function contrato(produto: {
  id: string;
  empresaId: string;
  filialId: string;
  categoriaId: string;
  nome: string;
  controleEstoque: string;
  marca: string | null;
  modelo: string | null;
  cor: string | null;
  armazenamento: string | null;
  condicao: 'NOVO' | 'SEMINOVO' | null;
  bateria: string | null;
  garantia: string | null;
  codigoBarras: string | null;
  precoCusto: Prisma.Decimal | null;
  precoVenda: Prisma.Decimal;
  excluidoEm: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): Produto {
  return {
    ...produto,
    controleEstoque: produto.controleEstoque as 'QUANTIDADE' | 'UNIDADES',
    precoCusto: produto.precoCusto?.toFixed(2) ?? null,
    precoVenda: produto.precoVenda.toFixed(2),
  };
}

class PrismaProdutosTransaction implements ProdutosTransaction {
  readonly auditoria;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
  }

  async categoriaPertenceEmpresa(categoriaId: string) {
    return (
      (await this.tx.categoria.findFirst({
        where: { id: categoriaId, empresaId: this.empresaId },
        select: { id: true },
      })) !== null
    );
  }

  async bloquearImportacao() {
    // Shared with category mutations; prevents ambiguous concurrent creation.
    await this.tx
      .$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${this.empresaId}), hashtext('catalogo-categorias'))) AS lock`;
  }

  categoriasPorNome(nome: string) {
    return this.tx.$queryRaw<
      { id: string; nome: string }[]
    >`SELECT id, nome FROM public.categorias WHERE empresa_id = ${this.empresaId}::uuid AND lower(nome) = lower(${nome}) ORDER BY id`;
  }

  criarCategoria(nome: string) {
    return this.tx.categoria.create({
      data: { empresaId: this.empresaId, nome },
      select: { id: true, nome: true },
    });
  }

  async exportarProdutos() {
    // A single products query captures the complete set; OFFSET pagination
    // could duplicate/omit IDs when product names change during the export.
    const produtos = await this.tx.produto.findMany({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        excluidoEm: null,
      },
      include: { categoria: { select: { nome: true } } },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    });
    return produtos.map(({ categoria, ...produto }) => ({
      produto: contrato(produto),
      categoria: categoria.nome,
    }));
  }

  async consultarImportacao(hash: string) {
    const rows = await this.tx.$queryRaw<
      { hash: string }[]
    >`SELECT hash FROM public.importacoes_produtos WHERE empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid AND hash = ${hash}`;
    return rows.length > 0;
  }

  async registrarImportacao(hash: string) {
    await this.tx
      .$executeRaw`INSERT INTO public.importacoes_produtos (empresa_id, filial_id, hash) VALUES (${this.empresaId}::uuid, ${this.filialId}::uuid, ${hash})`;
  }

  async criar(dados: NovoProduto) {
    const produto = await this.tx.produto.create({
      data: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        categoriaId: dados.categoriaId,
        nome: dados.nome,
        controleEstoque: dados.controleEstoque,
        marca: dados.marca ?? null,
        modelo: dados.modelo ?? null,
        cor: dados.cor ?? null,
        armazenamento: dados.armazenamento ?? null,
        condicao: dados.condicao ?? null,
        bateria: dados.bateria ?? null,
        garantia: dados.garantia ?? null,
        codigoBarras: dados.codigoBarras ?? null,
        precoCusto:
          dados.precoCusto == null
            ? null
            : new Prisma.Decimal(dados.precoCusto),
        precoVenda: new Prisma.Decimal(dados.precoVenda),
      },
    });
    return contrato(produto);
  }

  async listar(busca: BuscaProdutos) {
    const where: Prisma.ProdutoWhereInput = {
      empresaId: this.empresaId,
      filialId: this.filialId,
      excluidoEm: null,
    };
    if (busca.categoriaId) where.categoriaId = busca.categoriaId;
    if (busca.condicao) where.condicao = busca.condicao;
    if (busca.busca) {
      const trecho = busca.busca.replace(/[\\%_]/g, '\\$&');
      where.OR = [
        { nome: { contains: trecho, mode: 'insensitive' } },
        { marca: { contains: trecho, mode: 'insensitive' } },
        { modelo: { contains: trecho, mode: 'insensitive' } },
        { cor: { contains: trecho, mode: 'insensitive' } },
        { armazenamento: { contains: trecho, mode: 'insensitive' } },
        { codigoBarras: { contains: trecho, mode: 'insensitive' } },
      ];
    }
    const itens = await this.tx.produto.findMany({
      where,
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
      skip: (busca.pagina - 1) * busca.limite,
      take: busca.limite,
    });
    const total = await this.tx.produto.count({ where });
    return {
      itens: itens.map(contrato),
      total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }

  async consultar(id: string, bloquear = false) {
    if (bloquear) {
      const locked = await this.tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM public.produtos
        WHERE id = ${id}::UUID
          AND empresa_id = ${this.empresaId}::UUID
          AND filial_id = ${this.filialId}::UUID
          AND excluido_em IS NULL
        FOR UPDATE
      `;
      if (locked.length === 0)
        throw new ApplicationError('NOT_FOUND', 'Produto não encontrado.');
    }
    const produto = await this.tx.produto.findFirst({
      where: {
        id,
        empresaId: this.empresaId,
        filialId: this.filialId,
        excluidoEm: null,
      },
    });
    if (!produto)
      throw new ApplicationError('NOT_FOUND', 'Produto não encontrado.');
    return contrato(produto);
  }

  async editar(id: string, dados: AlteracaoProduto) {
    const atualizacao: Prisma.ProdutoUpdateInput = {};
    if (dados.nome !== undefined) atualizacao.nome = dados.nome;
    if (dados.categoriaId !== undefined)
      atualizacao.categoria = {
        connect: {
          id_empresaId: {
            id: dados.categoriaId,
            empresaId: this.empresaId,
          },
        },
      };
    if (dados.marca !== undefined) atualizacao.marca = dados.marca;
    if (dados.modelo !== undefined) atualizacao.modelo = dados.modelo;
    if (dados.cor !== undefined) atualizacao.cor = dados.cor;
    if (dados.armazenamento !== undefined)
      atualizacao.armazenamento = dados.armazenamento;
    if (dados.condicao !== undefined) atualizacao.condicao = dados.condicao;
    if (dados.bateria !== undefined) atualizacao.bateria = dados.bateria;
    if (dados.garantia !== undefined) atualizacao.garantia = dados.garantia;
    if (dados.codigoBarras !== undefined)
      atualizacao.codigoBarras = dados.codigoBarras;
    if (dados.precoCusto !== undefined)
      atualizacao.precoCusto =
        dados.precoCusto === null ? null : new Prisma.Decimal(dados.precoCusto);
    if (dados.precoVenda !== undefined)
      atualizacao.precoVenda = new Prisma.Decimal(dados.precoVenda);
    const produto = await this.tx.produto.update({
      where: {
        id_empresaId_filialId: {
          id,
          empresaId: this.empresaId,
          filialId: this.filialId,
        },
      },
      data: atualizacao,
    });
    return contrato(produto);
  }

  async excluir(id: string, excluidoEm: Date) {
    const [pendencia] = await this.tx.$queryRaw<{ existe: boolean }[]>`SELECT
      EXISTS (SELECT 1 FROM public.saldos_estoque WHERE produto_id = ${id}::uuid AND
        (quantidade_disponivel > 0 OR quantidade_reservada > 0 OR quantidade_em_transito > 0))
      OR EXISTS (SELECT 1 FROM public.unidades_fisicas WHERE produto_id = ${id}::uuid AND
        (NOT conferida OR classificacao_atual IS NOT NULL)) AS existe`;
    if (pendencia.existe)
      throw new ApplicationError(
        'CONFLICT',
        'Produto possui estoque ou unidade pendente.',
      );
    const produto = await this.tx.produto.update({
      where: {
        id_empresaId_filialId: {
          id,
          empresaId: this.empresaId,
          filialId: this.filialId,
        },
      },
      data: { excluidoEm },
    });
    return contrato(produto);
  }
}

@Injectable()
export class PrismaProdutosRepository extends ProdutosRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: ProdutosTransaction) => Promise<T>,
  ) {
    if (context.scope !== 'FILIAL') {
      throw new ApplicationError(
        'AUTHORIZATION',
        'A operação exige contexto de filial autorizado.',
      );
    }
    const op = prismaTransactionOperation((tx) =>
      operation(
        new PrismaProdutosTransaction(
          tx,
          context.empresaId,
          context.filialId,
          this.audit,
        ),
      ),
    );
    return context.access === 'READ_WRITE'
      ? this.transactions.write(context, op)
      : this.transactions.read(context, op);
  }
}
