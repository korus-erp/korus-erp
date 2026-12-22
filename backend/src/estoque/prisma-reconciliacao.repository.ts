import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { PrismaLocaisTransaction } from '../locais/prisma-locais.repository.js';
import { PrismaUnidadesFisicasTransaction } from '../unidades-fisicas/prisma-unidades-fisicas.repository.js';
import {
  PrismaEstoqueTransaction,
  chaveIdempotenciaDuplicada,
} from './prisma-estoque.repository.js';
import { PrismaComposicaoUnidades } from './prisma-composicao-unidades.js';
import {
  ReconciliacaoRepository,
  type ReconciliacaoTransaction,
  type ResultadoReconciliacao,
} from './reconciliacao.repository.js';
import {
  hashReconciliacao,
  type PlanoMovimentosReconciliacao,
  type ComandoReconciliacao,
} from './reconciliacao.js';

class PrismaReconciliacaoTransaction implements ReconciliacaoTransaction {
  readonly auditoria;
  private readonly estoque;
  private readonly locais;
  private readonly unidades;
  private readonly composicao;
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    private readonly usuarioId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
    this.estoque = new PrismaEstoqueTransaction(
      tx,
      empresaId,
      filialId,
      usuarioId,
      audit,
    );
    this.locais = new PrismaLocaisTransaction(
      tx,
      empresaId,
      filialId,
      usuarioId,
      audit,
    );
    this.unidades = new PrismaUnidadesFisicasTransaction(
      tx,
      empresaId,
      filialId,
      audit,
    );
    this.composicao = new PrismaComposicaoUnidades(tx, empresaId, filialId);
  }
  async bloquearChave(chave: string) {
    await this.estoque.bloquearChaveIdempotencia(chave);
  }
  async buscarRepeticao(chave: string) {
    const [row] = await this.tx.$queryRaw<
      { hash: string; ator: string; resultado: ResultadoReconciliacao }[]
    >`
      SELECT hash_conteudo AS hash, ator_usuario_id AS ator, resultado FROM public.reconciliacoes_estoque
      WHERE empresa_id = ${this.empresaId}::uuid AND chave_idempotencia = ${chave}::uuid`;
    return row ?? null;
  }
  async diagnosticar(produtoId: string) {
    await this.estoque.validarProduto(produtoId);
    const [produto] = await this.tx.$queryRaw<
      { controle: string }[]
    >`SELECT controle_estoque AS controle FROM public.produtos WHERE id = ${produtoId}::uuid`;
    if (produto.controle !== 'UNIDADES')
      throw new ApplicationError('CONFLICT', 'Produto não individualizado.');
    // Serializa criação/edição de locais durante a fotografia e sua confirmação.
    await this.tx
      .$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${this.empresaId}), hashtext(${'locais:' + this.filialId}))) AS lock`;
    const locais = await this.tx.$queryRaw<
      {
        id: string;
        codigo: string;
        descricao: string;
        ativo: boolean;
        versao: string;
        quantidade: number;
      }[]
    >`
      SELECT l.id, l.codigo, l.descricao, l.ativo, l.versao, coalesce(s.quantidade, 0)::int AS quantidade
      FROM public.locais_estoque l LEFT JOIN public.saldos_locais s ON s.local_id = l.id AND s.produto_id = ${produtoId}::uuid
      WHERE l.empresa_id = ${this.empresaId}::uuid AND l.filial_id = ${this.filialId}::uuid ORDER BY l.id`;
    for (const local of locais) await this.locais.bloquearLocal(local.id);
    const unidades = await this.composicao.consultar(produtoId);
    const saldos = await this.estoque.consultarSaldo(produtoId);
    const reservas = await this.tx.reservaVenda.findMany({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        produtoId,
        estado: 'ATIVA',
      },
      select: { id: true, unidadeId: true, localId: true, quantidade: true },
      orderBy: { id: 'asc' },
    });
    const loja = saldos.find((s) => s.classificacao === 'PROPRIO_LOJA')!;
    const versoes = await this.tx.$queryRaw<
      { id: string; versao: string }[]
    >`SELECT id, versao_estoque AS versao FROM public.unidades_fisicas WHERE produto_id = ${produtoId}::uuid ORDER BY id`;
    const movimentos = await this.tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM public.movimentos_estoque WHERE produto_id = ${produtoId}::uuid
      UNION ALL SELECT id FROM public.movimentos_locais WHERE produto_id = ${produtoId}::uuid
      UNION ALL SELECT id FROM public.reconciliacoes_estoque WHERE produto_id = ${produtoId}::uuid ORDER BY id`;
    const autorizacao = await this.tx.$queryRaw<
      { versao: string }[]
    >`SELECT concat(u.updated_at::text, '|', e.updated_at::text, '|', f.updated_at::text) AS versao
      FROM public.usuarios u JOIN public.empresas e ON e.id = u.empresa_id
      JOIN public.filiais f ON f.id = ${this.filialId}::uuid WHERE u.id = ${this.usuarioId}::uuid`;
    return {
      produtoId,
      base: hashReconciliacao({
        produtoId,
        usuarioId: this.usuarioId,
        locais,
        unidades,
        saldos,
        versoes,
        movimentos,
        reservas,
        autorizacao,
      }),
      coerente: await this.composicao.coerente(produtoId),
      saldo: loja.disponivel + loja.reservado,
      locais: locais.map(({ versao: _versao, ...l }) => l),
      unidades,
    };
  }
  async criarUnidade(produtoId: string, imeis: string[]) {
    return (await this.unidades.criar(produtoId, imeis)).id;
  }
  async posicionar(produtoId: string, ids: string[], localId: string | null) {
    if (
      localId !== null &&
      ids.length &&
      (await this.composicao.possuiConsumoOsPendente(produtoId, ids))
    )
      throw new ApplicationError(
        'CONFLICT',
        'Unidade de OS exige conferência APTA.',
      );
    return this.composicao.posicionar(
      produtoId,
      ids,
      localId === null ? null : 'PROPRIO_LOJA',
      localId,
    );
  }
  async ajustarLoja(
    produtoId: string,
    anterior: number,
    posterior: number,
    distribuicao: ResultadoReconciliacao['locais'],
    justificativa: string,
    plano: PlanoMovimentosReconciliacao,
    reconciliacaoId: string,
  ) {
    const ids: string[] = [];
    for (const realocacao of plano.realocacoes) {
      const comando = {
        produtoId,
        origemLocalId: realocacao.origemLocalId,
        destinoLocalId: realocacao.destinoLocalId,
        quantidade: realocacao.quantidade,
        chaveIdempotencia: randomUUID(),
        movimentoOriginalId: null,
        justificativa: null,
        observacao: `Reconciliação física ${reconciliacaoId}`,
      };
      const movimento = await this.locais.registrar(
        comando,
        hashReconciliacao(comando),
        realocacao,
      );
      ids.push(movimento.id);
    }
    for (const local of distribuicao) {
      await this.locais.saldoParaAtualizacao(produtoId, local.localId);
      await this.locais.atualizarSaldo(
        produtoId,
        local.localId,
        local.posterior,
      );
    }
    const saldo = await this.estoque.garantirSaldoParaAtualizacao(
      produtoId,
      'PROPRIO_LOJA',
    );
    if (
      saldo.disponivel + saldo.reservado !== anterior ||
      posterior < saldo.reservado
    )
      throw new ApplicationError('CONFLICT', 'Conferência desatualizada.');
    await this.estoque.atualizarSaldo(
      produtoId,
      'PROPRIO_LOJA',
      posterior - saldo.reservado,
    );
    for (const ajuste of plano.ajustes) {
      const comando = {
        produtoId,
        localId: ajuste.localId,
        classificacao: 'PROPRIO_LOJA' as const,
        tipo: 'AJUSTE' as const,
        sentido: ajuste.sentido,
        quantidade: ajuste.quantidade,
        custoUnitario: null,
        origem: null,
        destino: null,
        justificativa,
        observacao: 'Reconciliação física',
        operacaoVinculadaId: reconciliacaoId,
        chaveIdempotencia: randomUUID(),
      };
      const movimento = await this.estoque.registrarMovimento({
        ...comando,
        disponivelAnterior: ajuste.anterior - saldo.reservado,
        disponivelPosterior: ajuste.posterior - saldo.reservado,
        hashConteudo: hashReconciliacao(comando),
      });
      ids.push(movimento.id);
    }
    return ids;
  }
  async registrar(
    produtoId: string,
    comando: ComandoReconciliacao,
    hash: string,
    resultado: ResultadoReconciliacao,
  ) {
    try {
      await this.tx.$executeRaw`INSERT INTO public.reconciliacoes_estoque
        (id, empresa_id, filial_id, produto_id, chave_idempotencia, hash_conteudo, ator_usuario_id, resultado)
        VALUES (${resultado.id}::uuid, ${this.empresaId}::uuid, ${this.filialId}::uuid, ${produtoId}::uuid,
          ${comando.chaveIdempotencia}::uuid, ${hash}, ${this.usuarioId}::uuid, ${JSON.stringify(resultado)}::jsonb)`;
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError('CONFLICT', 'Chave já utilizada.');
      throw error;
    }
  }
}
@Injectable()
export class PrismaReconciliacaoRepository extends ReconciliacaoRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }
  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: ReconciliacaoTransaction) => Promise<T>,
  ) {
    if (context.scope !== 'FILIAL')
      throw new ApplicationError('AUTHORIZATION', 'Filial obrigatória.');
    return this.transactions.write(
      context,
      prismaTransactionOperation(async (tx, modulos) => {
        await modulos.exigirCapacidade('ESTOQUE');
        return operation(
          new PrismaReconciliacaoTransaction(
            tx,
            context.empresaId,
            context.filialId,
            context.usuarioId,
            this.audit,
          ),
        );
      }),
    );
  }
}
