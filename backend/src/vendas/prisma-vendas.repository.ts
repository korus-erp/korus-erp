import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import { PrismaCaixaTransaction } from '../caixa/prisma-caixa.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import type { Comando } from './venda.js';
import {
  VendasRepository,
  type AlteracaoCliente,
  type Cliente,
  type Venda,
  type VendasTransaction,
  type Registro,
  type Filtro,
  type Pagina,
} from './vendas.repository.js';

const cabecalho = {
  id: true,
  caixaId: true,
  vendedorId: true,
  clienteId: true,
  estado: true,
  versao: true,
  criadaEm: true,
  expiraEm: true,
  concluidaEm: true,
} satisfies Prisma.VendaSelect;

export function valoresHistoricos(
  perfil: FilialAuthorizationContext['perfil'],
  preco: Prisma.Decimal,
  custo?: { precoCusto: Prisma.Decimal } | null,
) {
  const precoUnitario = preco.toFixed(2, Prisma.Decimal.ROUND_HALF_UP);
  if (perfil !== 'ADMINISTRADOR') return { precoUnitario };
  return {
    precoUnitario,
    precoCusto:
      custo?.precoCusto.toFixed(2, Prisma.Decimal.ROUND_HALF_UP) ?? null,
  };
}

function paginar({ pagina, limite }: Pagina) {
  return { skip: (pagina - 1) * limite, take: limite };
}

class PrismaVendasTransaction implements VendasTransaction {
  readonly auditoria;
  readonly caixa;
  private readonly escopo;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly ctx: FilialAuthorizationContext,
    audit: PrismaAuditRepositoryFactory,
  ) {
    const { empresaId, filialId, usuarioId } = ctx;
    this.escopo = { empresaId, filialId };
    this.auditoria = audit.forTransaction(tx);
    this.caixa = new PrismaCaixaTransaction(
      tx,
      empresaId,
      filialId,
      usuarioId,
      audit,
    );
  }

  async buscarChave(chaveIdempotencia: string) {
    await this.tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(
      hashtext(${this.ctx.empresaId}), hashtext(${'venda:' + chaveIdempotencia}))) AS lock`;
    return this.tx.chaveVenda.findFirst({
      where: { ...this.escopo, chaveIdempotencia },
      select: {
        acao: true,
        atorUsuarioId: true,
        hashConteudo: true,
        vendaId: true,
        estado: true,
        versao: true,
        clienteId: true,
        expiraEm: true,
      },
    });
  }

  async registrar({ chaveIdempotencia }: Comando, registro: Registro) {
    const result = await this.tx.chaveVenda.createMany({
      data: [{ ...this.escopo, ...registro, chaveIdempotencia }],
      skipDuplicates: true,
    });
    if (!result.count)
      throw new ApplicationError('CONFLICT', 'Chave ou versão em uso.');
  }

  async criar(caixaId: string) {
    // Somente as colunas de abertura são graváveis pelo runtime.
    const [venda] = await this.tx.$queryRaw<Venda[]>`
      INSERT INTO public.vendas(id,empresa_id,filial_id,vendedor_id,caixa_id)
      VALUES(gen_random_uuid(),${this.ctx.empresaId}::uuid,${this.ctx.filialId}::uuid,
        ${this.ctx.usuarioId}::uuid,${caixaId}::uuid)
      RETURNING id,caixa_id AS "caixaId",vendedor_id AS "vendedorId",cliente_id AS "clienteId",
        estado,versao,criada_em AS "criadaEm",expira_em AS "expiraEm",concluida_em AS "concluidaEm"`;
    return venda;
  }

  async consultar(id: string, bloquear = false) {
    if (bloquear) {
      await this.tx.$queryRaw`SELECT id FROM public.vendas WHERE id=${id}::uuid
        AND empresa_id=${this.ctx.empresaId}::uuid AND filial_id=${this.ctx.filialId}::uuid FOR UPDATE`;
    }
    const venda = await this.tx.venda.findFirst({
      where: { ...this.escopo, id },
      select: cabecalho,
    });
    if (!venda)
      throw new ApplicationError('NOT_FOUND', 'Venda não encontrada.');
    return venda;
  }

  buscarCliente(filtro: { id: string } | { cpf: string }) {
    return this.tx.cliente.findFirst({
      where: { empresaId: this.ctx.empresaId, ...filtro },
      select: { id: true, cpf: true, nome: true, telefone: true },
    });
  }

  async vincular(venda: Venda, cliente: Omit<Cliente, 'id'>) {
    const [inserido] = await this.tx.$queryRaw<{ id: string }[]>`
      INSERT INTO public.clientes(id,empresa_id,cpf,nome,telefone)
      VALUES(gen_random_uuid(),${this.ctx.empresaId}::uuid,${cliente.cpf},${cliente.nome},${cliente.telefone})
      ON CONFLICT (empresa_id,cpf) DO NOTHING
      RETURNING id`;
    let clienteId: string;
    let alteracao: AlteracaoCliente = {
      clienteCriado: false,
      nomeAlterado: false,
      telefoneAlterado: false,
    };
    if (inserido) {
      clienteId = inserido.id;
      alteracao = {
        clienteCriado: true,
        nomeAlterado: false,
        telefoneAlterado: false,
      };
    } else if (cliente.nome !== null || cliente.telefone !== null) {
      const [existente] = await this.tx.$queryRaw<
        { id: string; nome: string | null; telefone: string | null }[]
      >`
        SELECT id,nome,telefone FROM public.clientes
        WHERE empresa_id=${this.ctx.empresaId}::uuid AND cpf=${cliente.cpf}
        FOR NO KEY UPDATE`;
      if (!existente)
        throw new ApplicationError('CONFLICT', 'Cadastro indisponível.');
      clienteId = existente.id;
      const nomeAlterado = existente.nome === null && cliente.nome !== null;
      const telefoneAlterado =
        existente.telefone === null && cliente.telefone !== null;
      if (nomeAlterado || telefoneAlterado) {
        await this.tx.$executeRaw`
          UPDATE public.clientes
          SET nome = COALESCE(nome, ${cliente.nome}),
              telefone = COALESCE(telefone, ${cliente.telefone})
          WHERE id = ${existente.id}::uuid
            AND empresa_id = ${this.ctx.empresaId}::uuid`;
        alteracao = {
          clienteCriado: false,
          nomeAlterado,
          telefoneAlterado,
        };
      }
    } else {
      const cadastro = await this.buscarCliente({ cpf: cliente.cpf });
      if (!cadastro)
        throw new ApplicationError('CONFLICT', 'Cadastro indisponível.');
      clienteId = cadastro.id;
    }
    const atualizada = await this.tx.venda.update({
      where: { id: venda.id, ...this.escopo, versao: venda.versao },
      data: { clienteId, versao: { increment: 1 } },
      select: cabecalho,
    });
    return { venda: atualizada, alteracao };
  }

  async listar(filtro: Filtro) {
    const { inicio, fim, estado, vendedorId, clienteId } = filtro;
    const where = {
      ...this.escopo,
      estado,
      vendedorId,
      clienteId,
      criadaEm: { gte: inicio, lt: fim },
    };
    const itens = await this.tx.venda.findMany({
      where,
      select: cabecalho,
      orderBy: [{ criadaEm: 'desc' }, { id: 'desc' }],
      ...paginar(filtro),
    });
    return { itens, total: await this.tx.venda.count({ where }) };
  }

  async itens(vendaId: string) {
    const admin = this.ctx.perfil === 'ADMINISTRADOR';
    const rows = await this.tx.itemVenda.findMany({
      where: { ...this.escopo, vendaId },
      orderBy: [{ criadoEm: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        produtoId: true,
        localId: true,
        nomeProduto: true,
        controleEstoque: true,
        quantidade: true,
        precoUnitario: true,
        unidades: {
          select: { unidadeId: true },
          orderBy: { unidadeId: 'asc' },
        },
        custo: admin ? { select: { precoCusto: true } } : false,
      },
    });
    return rows.map(({ precoUnitario, unidades, custo, ...item }) => ({
      ...item,
      ...valoresHistoricos(this.ctx.perfil, precoUnitario, custo),
      unidadesIds: unidades.map((u) => u.unidadeId),
    }));
  }

  async historico(vendaId: string, pagina: Pagina) {
    const where = { ...this.escopo, vendaId };
    const itens = await this.tx.chaveVenda.findMany({
      where,
      orderBy: { versao: 'asc' },
      select: {
        acao: true,
        versao: true,
        atorUsuarioId: true,
        ocorridoEm: true,
      },
      ...paginar(pagina),
    });
    return { itens, total: await this.tx.chaveVenda.count({ where }) };
  }
}

@Injectable()
export class PrismaVendasRepository extends VendasRepository {
  constructor(
    private readonly executor: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    ctx: FilialAuthorizationContext,
    modo: 'leitura' | 'escrita',
    fn: (tx: VendasTransaction) => Promise<T>,
  ) {
    const op = prismaTransactionOperation((tx) =>
      fn(new PrismaVendasTransaction(tx, ctx, this.audit)),
    );
    return modo === 'leitura'
      ? this.executor.read(ctx, op, {
          consistentSnapshot: true,
          sqlReadOnly: true,
        })
      : this.executor.write(ctx, op);
  }
}
