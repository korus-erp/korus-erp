import {
  locaisDisponiveis,
  reservaLocal,
  paginaDisponivel,
} from '../estoque/prisma-disponibilidade-venda.js';
import { Injectable } from '@nestjs/common';
import { PrismaComposicaoUnidades } from '../estoque/prisma-composicao-unidades.js';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  PrismaEstoqueTransaction,
  chaveIdempotenciaDuplicada,
} from '../estoque/prisma-estoque.repository.js';
import type { TransferenciaLocal } from './local.js';
import {
  LocaisRepository,
  type Local,
  type LocaisTransaction,
  type BuscaLocais,
  type BuscaLocalEstoque,
  type MovimentoLocal,
  type SaldoLocal,
} from './locais.repository.js';

/** Participante de infraestrutura; nunca cria/fecha transações. */
export class PrismaLocaisTransaction implements LocaisTransaction {
  readonly auditoria;
  readonly unidades;
  private readonly estoque: PrismaEstoqueTransaction;
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    private readonly usuarioId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
    this.unidades = new PrismaComposicaoUnidades(tx, empresaId, filialId);
    this.estoque = new PrismaEstoqueTransaction(
      tx,
      empresaId,
      filialId,
      usuarioId,
      audit,
    );
  }
  async listar(busca: BuscaLocais) {
    const where = Prisma.sql`empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid
      ${busca.ativo === undefined ? Prisma.empty : Prisma.sql`AND ativo = ${busca.ativo}`}
      ${busca.busca === undefined ? Prisma.empty : Prisma.sql`AND (position(lower(${busca.busca}) in lower(codigo)) > 0 OR position(lower(${busca.busca}) in lower(descricao)) > 0)`}`;
    const itens = await this.tx.$queryRaw<
      Local[]
    >`SELECT id, codigo, descricao, ativo, protegido
      FROM public.locais_estoque WHERE ${where} ORDER BY codigo, id
      LIMIT ${busca.limite} OFFSET ${(busca.pagina - 1) * busca.limite}`;
    const [total] = await this.tx.$queryRaw<
      { total: number }[]
    >`SELECT count(*)::int AS total FROM public.locais_estoque WHERE ${where}`;
    return {
      itens,
      total: total.total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }
  async criar(dados: { codigo: string; descricao: string }) {
    await this.bloquearCatalogo();
    const [local] = await this.tx.$queryRaw<
      Local[]
    >`INSERT INTO public.locais_estoque
      (empresa_id, filial_id, codigo, descricao) VALUES
      (${this.empresaId}::uuid, ${this.filialId}::uuid, ${dados.codigo}, ${dados.descricao})
      ON CONFLICT (empresa_id, filial_id, codigo) DO NOTHING
      RETURNING id, codigo, descricao, ativo, protegido`;
    return local ?? null;
  }
  async bloquearLocal(id: string) {
    await this.tx
      .$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${this.empresaId}), hashtext(${'local:' + id}))) AS lock`;
    const [local] = await this.tx.$queryRaw<
      Local[]
    >`SELECT id, codigo, descricao, ativo, protegido
      FROM public.locais_estoque WHERE id = ${id}::uuid AND empresa_id = ${this.empresaId}::uuid
      AND filial_id = ${this.filialId}::uuid`;
    if (!local)
      throw new ApplicationError('NOT_FOUND', 'Local não encontrado.');
    return local;
  }
  async bloquearCatalogo() {
    await this.tx
      .$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${this.empresaId}), hashtext(${'locais:' + this.filialId}))) AS lock`;
  }
  async editar(id: string, dados: { descricao?: string; ativo?: boolean }) {
    const [local] = await this.tx.$queryRaw<
      Local[]
    >`UPDATE public.locais_estoque
      SET descricao = coalesce(${dados.descricao ?? null}::text, descricao),
      ativo = coalesce(${dados.ativo ?? null}::boolean, ativo)
      WHERE id = ${id}::uuid AND empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid
      RETURNING id, codigo, descricao, ativo, protegido`;
    return local;
  }
  async temSaldo(id: string) {
    const [row] = await this.tx.$queryRaw<{ existe: boolean }[]>`SELECT EXISTS (
      SELECT 1 FROM public.saldos_locais WHERE local_id = ${id}::uuid AND quantidade > 0
      AND empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid) AS existe`;
    return row.existe;
  }
  async listarSaldos(busca: BuscaLocalEstoque) {
    if (busca.paraVenda) {
      return paginaDisponivel<SaldoLocal>(
        this.tx,
        busca,
        Prisma.sql`
        SELECT local_id AS "localId", produto_id AS "produtoId", nome AS produto, descricao AS local,
          quantidade, disponivel, reservado
        FROM (${locaisDisponiveis(this.empresaId, this.filialId)}) d WHERE true
        ${busca.produtoId ? Prisma.sql`AND produto_id=${busca.produtoId}::uuid` : Prisma.empty}
        ${busca.localId ? Prisma.sql`AND local_id=${busca.localId}::uuid` : Prisma.empty}
      `,
        Prisma.sql`produto,"produtoId","localId"`,
      );
    }
    const where = Prisma.sql`sl.empresa_id = ${this.empresaId}::uuid AND sl.filial_id = ${this.filialId}::uuid
      ${busca.produtoId ? Prisma.sql`AND sl.produto_id = ${busca.produtoId}::uuid` : Prisma.empty}
      ${busca.localId ? Prisma.sql`AND sl.local_id = ${busca.localId}::uuid` : Prisma.empty}`;
    const itens = await this.tx.$queryRaw<
      SaldoLocal[]
    >`SELECT sl.local_id AS "localId", sl.produto_id AS "produtoId",
      sl.quantidade, comprometido.reservado, sl.quantidade-comprometido.reservado AS disponivel, l.descricao AS local, p.nome AS produto
      FROM public.saldos_locais sl ${reservaLocal} JOIN public.locais_estoque l ON l.id = sl.local_id
      JOIN public.produtos p ON p.id = sl.produto_id WHERE ${where}
      ORDER BY p.nome, sl.produto_id, sl.local_id LIMIT ${busca.limite} OFFSET ${(busca.pagina - 1) * busca.limite}`;
    const [total] = await this.tx.$queryRaw<
      { total: number }[]
    >`SELECT count(*)::int AS total FROM public.saldos_locais sl WHERE ${where}`;
    return {
      itens,
      total: total.total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }
  private movimentoSelect() {
    return Prisma.sql`m.unidades_ids AS "unidadesIds", m.id, m.produto_id AS "produtoId", m.origem_local_id AS "origemLocalId",
      m.destino_local_id AS "destinoLocalId", m.quantidade, m.movimento_original_id AS "movimentoOriginalId",
      m.justificativa, m.observacao, m.ator_usuario_id AS "atorUsuarioId", m.ocorrido_em AS "ocorridoEm",
      m.origem_anterior AS "origemAnterior", m.origem_posterior AS "origemPosterior",
      m.destino_anterior AS "destinoAnterior", m.destino_posterior AS "destinoPosterior", m.hash_conteudo AS "hashConteudo"`;
  }
  async listarMovimentos(busca: BuscaLocalEstoque) {
    const where = Prisma.sql`m.empresa_id = ${this.empresaId}::uuid AND m.filial_id = ${this.filialId}::uuid
      ${busca.produtoId ? Prisma.sql`AND m.produto_id = ${busca.produtoId}::uuid` : Prisma.empty}
      ${busca.localId ? Prisma.sql`AND (m.origem_local_id = ${busca.localId}::uuid OR m.destino_local_id = ${busca.localId}::uuid)` : Prisma.empty}`;
    const itens = await this.tx.$queryRaw<
      Array<
        MovimentoLocal & {
          origem: string;
          destino: string;
          produto: string;
          responsavel: string;
        }
      >
    >`
      SELECT ${this.movimentoSelect()}, o.descricao AS origem, d.descricao AS destino, p.nome AS produto,
        coalesce(public.korus_local_movimento_responsavel(m.id), 'Responsável indisponível') AS responsavel
      FROM public.movimentos_locais m JOIN public.locais_estoque o ON o.id = m.origem_local_id
      JOIN public.locais_estoque d ON d.id = m.destino_local_id JOIN public.produtos p ON p.id = m.produto_id
      WHERE ${where}
      ORDER BY m.ocorrido_em DESC, m.id DESC LIMIT ${busca.limite} OFFSET ${(busca.pagina - 1) * busca.limite}`;
    const [total] = await this.tx.$queryRaw<
      { total: number }[]
    >`SELECT count(*)::int AS total FROM public.movimentos_locais m WHERE ${where}`;
    return {
      itens,
      total: total.total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }
  async bloquearChave(chave: string) {
    await this.estoque.bloquearChaveIdempotencia(chave);
    if (await this.estoque.buscarMovimentoPorChave(chave))
      throw new ApplicationError('CONFLICT', 'Chave já utilizada.');
  }
  async buscarRepeticao(chave: string) {
    const [row] = await this.tx.$queryRaw<
      MovimentoLocal[]
    >`SELECT ${this.movimentoSelect()}
      FROM public.movimentos_locais m WHERE empresa_id = ${this.empresaId}::uuid AND chave_idempotencia = ${chave}::uuid`;
    return row ?? null;
  }
  async validarProduto(id: string) {
    await this.estoque.validarProduto(id);
  }
  async validarCorrecao(id: string, produtoId: string) {
    const [row] = await this.tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM public.movimentos_locais
      WHERE id = ${id}::uuid AND produto_id = ${produtoId}::uuid AND empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid`;
    if (!row)
      throw new ApplicationError('NOT_FOUND', 'Movimento não encontrado.');
  }
  async saldoParaAtualizacao(produtoId: string, localId: string) {
    await this.tx
      .$executeRaw`INSERT INTO public.saldos_locais (empresa_id, filial_id, produto_id, local_id, quantidade)
      VALUES (${this.empresaId}::uuid, ${this.filialId}::uuid, ${produtoId}::uuid, ${localId}::uuid, 0)
      ON CONFLICT (empresa_id, filial_id, produto_id, local_id) DO NOTHING`;
    const [row] = await this.tx.$queryRaw<
      { quantidade: number }[]
    >`SELECT quantidade FROM public.saldos_locais
      WHERE empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid
      AND produto_id = ${produtoId}::uuid AND local_id = ${localId}::uuid FOR UPDATE`;
    return row.quantidade;
  }
  async atualizarSaldo(produtoId: string, localId: string, quantidade: number) {
    const reservas = await this.tx.reservaVenda.aggregate({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        produtoId,
        localId,
        estado: 'ATIVA',
      },
      _sum: { quantidade: true },
    });
    if (quantidade < (reservas._sum.quantidade ?? 0))
      throw new ApplicationError('CONFLICT', 'Saldo local comprometido.');
    await this.tx
      .$executeRaw`UPDATE public.saldos_locais SET quantidade = ${quantidade}
      WHERE empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid
      AND produto_id = ${produtoId}::uuid AND local_id = ${localId}::uuid`;
  }
  async registrar(
    c: TransferenciaLocal,
    hash: string,
    s: {
      origemAnterior: number;
      origemPosterior: number;
      destinoAnterior: number;
      destinoPosterior: number;
    },
  ) {
    try {
      const [id] = await this.tx.$queryRaw<
        { id: string }[]
      >`INSERT INTO public.movimentos_locais
      (empresa_id, filial_id, produto_id, origem_local_id, destino_local_id, quantidade, movimento_original_id,
       justificativa, observacao, chave_idempotencia, hash_conteudo, ator_usuario_id,
       origem_anterior, origem_posterior, destino_anterior, destino_posterior, unidades_ids)
      VALUES (${this.empresaId}::uuid, ${this.filialId}::uuid, ${c.produtoId}::uuid,
       ${c.origemLocalId}::uuid, ${c.destinoLocalId}::uuid, ${c.quantidade}, ${c.movimentoOriginalId}::uuid,
       ${c.justificativa}, ${c.observacao}, ${c.chaveIdempotencia}::uuid, ${hash}, ${this.usuarioId}::uuid,
       ${s.origemAnterior}, ${s.origemPosterior}, ${s.destinoAnterior}, ${s.destinoPosterior}, ${c.unidadesIds ?? []}::uuid[])
       ON CONFLICT (empresa_id, chave_idempotencia) DO NOTHING RETURNING id`;
      if (!id) throw new ApplicationError('CONFLICT', 'Chave já utilizada.');
      const [movimento] = await this.tx.$queryRaw<
        MovimentoLocal[]
      >`SELECT ${this.movimentoSelect()} FROM public.movimentos_locais m WHERE id = ${id.id}::uuid`;
      return movimento;
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError('CONFLICT', 'Chave já utilizada.');
      throw error;
    }
  }
}
@Injectable()
export class PrismaLocaisRepository extends LocaisRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }
  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: LocaisTransaction) => Promise<T>,
    paraVenda = false,
  ) {
    if (context.scope !== 'FILIAL')
      throw new ApplicationError('AUTHORIZATION', 'Filial obrigatória.');
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('ESTOQUE');
      if (paraVenda) await modulos.exigirCapacidade('VENDAS_CAIXA');
      return operation(
        new PrismaLocaisTransaction(
          tx,
          context.empresaId,
          context.filialId,
          context.usuarioId,
          this.audit,
        ),
      );
    });
    return context.access === 'READ_WRITE'
      ? this.transactions.write(context, op)
      : this.transactions.read(context, op);
  }
}
