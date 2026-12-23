import {
  locaisDisponiveis,
  reservaLocal,
  paginaDisponivel,
} from './prisma-disponibilidade-venda.js';
import { Injectable } from '@nestjs/common';
import { minimizeAuditText } from '../audit/audit-text.js';
import { PrismaComposicaoUnidades } from './prisma-composicao-unidades.js';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  EstoqueRepository,
  type BuscaMovimentos,
  type BuscaSaldos,
  type DadosMovimento,
  type EstoqueTransaction,
  type MovimentoEstoque,
  type MovimentoEstoquePublico,
  type PaginaMovimentos,
  type PaginaSaldos,
  type ProdutoResumo,
  type SaldoEstoque,
} from './estoque.repository.js';
import type {
  ComandoMovimento,
  EstoqueClassificacao,
  MovimentoEstoqueSentido,
  MovimentoEstoqueTipo,
} from './movimento.js';

type SaldoRow = {
  produtoId: string;
  classificacao: EstoqueClassificacao;
  quantidadeDisponivel: number;
  quantidadeReservada: number;
  quantidadeEmTransito: number;
  atualizadoEm: Date;
};

type MovimentoRow = {
  vendaId?: string | null;
  itemVendaId?: string | null;
  reservadoPosterior?: number | null;
  transitoPosterior?: number | null;
  unidadesIds: string[];
  localId: string | null;
  id: string;
  empresaId: string;
  filialId: string;
  produtoId: string;
  classificacao: EstoqueClassificacao;
  tipo: MovimentoEstoqueTipo;
  sentido: MovimentoEstoqueSentido;
  quantidade: number;
  custoUnitario: Prisma.Decimal | null;
  origem: string | null;
  destino: string | null;
  justificativa: string | null;
  observacao: string | null;
  operacaoVinculadaId: string | null;
  chaveIdempotencia: string;
  hashConteudo: string;
  disponivelAnterior: number;
  disponivelPosterior: number;
  atorUsuarioId: string;
  ocorridoEm: Date;
  produto?: ProdutoResumo;
};

type SaldoBrutoRow = {
  produto_id: string;
  classificacao: EstoqueClassificacao;
  quantidade_disponivel: number;
  quantidade_reservada: number;
  quantidade_em_transito: number;
  atualizado_em: Date;
};

const CLASSIFICACOES: readonly EstoqueClassificacao[] = [
  'PROPRIO_LOJA',
  'PROPRIO_TERCEIRO',
];

function contratoSaldo(saldo: SaldoRow): SaldoEstoque {
  return {
    produtoId: saldo.produtoId,
    classificacao: saldo.classificacao,
    disponivel: saldo.quantidadeDisponivel,
    reservado: saldo.quantidadeReservada,
    emTransito: saldo.quantidadeEmTransito,
    atualizadoEm: saldo.atualizadoEm,
  };
}

function contratoMovimento(movimento: MovimentoRow): MovimentoEstoque {
  return {
    reservadoPosterior: movimento.reservadoPosterior,
    transitoPosterior: movimento.transitoPosterior,
    id: movimento.id,
    unidadesIds: movimento.unidadesIds,
    localId: movimento.localId,
    empresaId: movimento.empresaId,
    filialId: movimento.filialId,
    produtoId: movimento.produtoId,
    classificacao: movimento.classificacao,
    tipo: movimento.tipo,
    sentido: movimento.sentido,
    quantidade: movimento.quantidade,
    custoUnitario: movimento.custoUnitario?.toFixed(2) ?? null,
    origem: movimento.origem,
    destino: movimento.destino,
    justificativa: movimento.justificativa,
    observacao: movimento.observacao,
    ...(movimento.vendaId && movimento.itemVendaId
      ? { vendaId: movimento.vendaId, itemVendaId: movimento.itemVendaId }
      : {}),
    operacaoVinculadaId: movimento.operacaoVinculadaId,
    chaveIdempotencia: movimento.chaveIdempotencia,
    hashConteudo: movimento.hashConteudo,
    disponivelAnterior: movimento.disponivelAnterior,
    disponivelPosterior: movimento.disponivelPosterior,
    atorUsuarioId: movimento.atorUsuarioId,
    ocorridoEm: movimento.ocorridoEm,
    ...(movimento.produto ? { produto: movimento.produto } : {}),
  };
}

function movimentoPublico(
  movimento: MovimentoEstoque,
): MovimentoEstoquePublico {
  const {
    chaveIdempotencia: _chave,
    hashConteudo: _hash,
    ...publico
  } = movimento;
  return publico;
}

export function chaveIdempotenciaDuplicada(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2002') return true;
  const driver = error.meta?.driverAdapterError as
    | {
        cause?: {
          originalCode?: string;
          kind?: string;
          constraint?: { index?: string };
        };
      }
    | undefined;
  return (
    error.code === 'P2010' &&
    driver?.cause?.originalCode === '23505' &&
    (driver.cause.kind === 'UniqueConstraintViolation' ||
      driver.cause.constraint?.index ===
        'movimentos_estoque_empresa_id_chave_idempotencia_key')
  );
}

/** Apenas infraestrutura: compor com o mesmo cliente/contexto da transação externa. */
export class PrismaEstoqueTransaction implements EstoqueTransaction {
  readonly auditoria;
  readonly unidades;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    private readonly usuarioId: string,
    audit: PrismaAuditRepositoryFactory,
    private readonly vendasHabilitadas = false,
    private readonly ordensServicoHabilitadas = false,
  ) {
    this.auditoria = audit.forTransaction(tx);
    this.unidades = new PrismaComposicaoUnidades(tx, empresaId, filialId);
  }

  async bloquearChaveIdempotencia(chave: string) {
    await this.tx.$queryRaw`
      SELECT 1 AS locked
      FROM (
        SELECT pg_advisory_xact_lock(
          hashtext(${this.empresaId}),
          hashtext(${chave})
        )
      ) AS lock
    `;
  }

  async buscarMovimentoPorChave(chave: string) {
    const movimento = await this.tx.movimentoEstoque.findUnique({
      where: {
        empresaId_chaveIdempotencia: {
          empresaId: this.empresaId,
          chaveIdempotencia: chave,
        },
      },
    });
    return movimento ? contratoMovimento(movimento) : null;
  }

  async validarProduto(produtoId: string) {
    const produtos = await this.tx.$queryRaw<
      Array<{ id: string; controle_estoque: string }>
    >`
      SELECT id, controle_estoque
      FROM public.produtos
      WHERE id = ${produtoId}::UUID
        AND empresa_id = ${this.empresaId}::UUID
        AND filial_id = ${this.filialId}::UUID
        AND excluido_em IS NULL
      FOR UPDATE
    `;
    if (produtos.length === 0)
      throw new ApplicationError('NOT_FOUND', 'Produto não encontrado.');
  }

  async referenciaDeVenda(id: string) {
    const [r] = await this.tx.$queryRaw<
      { vinculada: boolean }[]
    >`SELECT public.korus_referencia_venda(
      ${id}::uuid, ${this.empresaId}::uuid, ${this.filialId}::uuid) AS vinculada`;
    return r.vinculada;
  }

  async referenciaDeOs(id: string) {
    const [row] = await this.tx.$queryRaw<{ vinculada: boolean }[]>`
      SELECT public.korus_estoque_operacao_vinculada_os(${id}::uuid) AS vinculada`;
    return row.vinculada;
  }

  async bloquearDestino(produtoId: string, localId: string) {
    await this.tx
      .$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${this.empresaId}), hashtext(${'local:' + localId}))) AS lock`;
    const [local] = await this.tx.$queryRaw<
      { ativo: boolean }[]
    >`SELECT ativo FROM public.locais_estoque
      WHERE id = ${localId}::uuid AND empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid`;
    if (!local)
      throw new ApplicationError('NOT_FOUND', 'Local não encontrado.');
    if (!local.ativo) throw new ApplicationError('CONFLICT', 'Local inativo.');
    await this.tx
      .$executeRaw`INSERT INTO public.saldos_locais (empresa_id, filial_id, produto_id, local_id, quantidade)
      VALUES (${this.empresaId}::uuid, ${this.filialId}::uuid, ${produtoId}::uuid, ${localId}::uuid, 0)
      ON CONFLICT (empresa_id, filial_id, produto_id, local_id) DO NOTHING`;
    const [saldo] = await this.tx.$queryRaw<
      { quantidade: number }[]
    >`SELECT quantidade FROM public.saldos_locais
      WHERE empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid AND produto_id = ${produtoId}::uuid
      AND local_id = ${localId}::uuid FOR UPDATE`;
    return saldo;
  }

  async atualizarLocal(comando: ComandoMovimento) {
    const [produto] = await this.tx.$queryRaw<
      { controle: string }[]
    >`SELECT controle_estoque AS controle FROM public.produtos
      WHERE id = ${comando.produtoId}::uuid AND empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid`;
    if (produto.controle !== 'QUANTIDADE' && !comando.unidadesIds)
      throw new ApplicationError(
        'CONFLICT',
        'Produto exige integração de unidades e reconciliação.',
      );
    if (comando.localId === null) return;
    const saldo = await this.bloquearDestino(
      comando.produtoId,
      comando.localId,
    );
    const quantidade =
      saldo.quantidade +
      (comando.sentido === 'AUMENTO'
        ? comando.quantidade
        : -comando.quantidade);
    const comprometido = await this.tx.reservaVenda.aggregate({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        produtoId: comando.produtoId,
        localId: comando.localId,
        estado: 'ATIVA',
      },
      _sum: { quantidade: true },
    });
    if (
      quantidade < (comprometido._sum.quantidade ?? 0) ||
      quantidade > 2147483647
    )
      throw new ApplicationError('CONFLICT', 'Saldo local insuficiente.');
    await this.tx
      .$executeRaw`UPDATE public.saldos_locais SET quantidade = ${quantidade}
      WHERE empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid
      AND produto_id = ${comando.produtoId}::uuid AND local_id = ${comando.localId}::uuid`;
  }

  async garantirSaldoParaAtualizacao(
    produtoId: string,
    classificacao: EstoqueClassificacao,
  ) {
    await this.tx.$executeRaw`
      INSERT INTO public.saldos_estoque (
        empresa_id,
        filial_id,
        produto_id,
        classificacao,
        quantidade_disponivel,
        quantidade_reservada,
        quantidade_em_transito
      )
      VALUES (
        ${this.empresaId}::UUID,
        ${this.filialId}::UUID,
        ${produtoId}::UUID,
        ${classificacao}::public.estoque_classificacao,
        0,
        0,
        0
      )
      ON CONFLICT (empresa_id, filial_id, produto_id, classificacao)
      DO NOTHING
    `;
    const [saldo] = await this.tx.$queryRaw<SaldoBrutoRow[]>`
      SELECT
        produto_id,
        classificacao,
        quantidade_disponivel,
        quantidade_reservada,
        quantidade_em_transito,
        atualizado_em
      FROM public.saldos_estoque
      WHERE empresa_id = ${this.empresaId}::UUID
        AND filial_id = ${this.filialId}::UUID
        AND produto_id = ${produtoId}::UUID
        AND classificacao = ${classificacao}::public.estoque_classificacao
      FOR UPDATE
    `;
    if (!saldo)
      throw new ApplicationError(
        'INTERNAL',
        'Não foi possível obter o saldo para atualização.',
      );
    return {
      produtoId: saldo.produto_id,
      classificacao: saldo.classificacao,
      disponivel: saldo.quantidade_disponivel,
      reservado: saldo.quantidade_reservada,
      emTransito: saldo.quantidade_em_transito,
      atualizadoEm: saldo.atualizado_em,
    };
  }

  async atualizarSaldo(
    produtoId: string,
    classificacao: EstoqueClassificacao,
    disponivel: number,
  ) {
    const saldo = await this.tx.saldoEstoque.update({
      where: {
        empresaId_filialId_produtoId_classificacao: {
          empresaId: this.empresaId,
          filialId: this.filialId,
          produtoId,
          classificacao,
        },
      },
      data: { quantidadeDisponivel: disponivel },
    });
    return contratoSaldo(saldo);
  }

  async registrarMovimento(dados: DadosMovimento) {
    const [local] = await this.tx.$queryRaw<
      { existe: boolean }[]
    >`SELECT EXISTS (
      SELECT 1 FROM public.movimentos_locais WHERE empresa_id = ${this.empresaId}::uuid
      AND chave_idempotencia = ${dados.chaveIdempotencia}::uuid) AS existe`;
    if (local.existe)
      throw new ApplicationError('CONFLICT', 'Chave já utilizada.');
    try {
      const movimento = await this.tx.movimentoEstoque.create({
        data: {
          ...dados.baixaVenda,
          inspecaoVendaId: dados.inspecaoVendaId,
          unidadesIds: dados.unidadesIds ?? [],
          empresaId: this.empresaId,
          filialId: this.filialId,
          produtoId: dados.produtoId,
          localId: dados.localId,
          classificacao: dados.classificacao,
          tipo: dados.tipo,
          sentido: dados.sentido,
          quantidade: dados.quantidade,
          custoUnitario:
            dados.custoUnitario === null
              ? null
              : new Prisma.Decimal(dados.custoUnitario),
          origem: dados.origem,
          destino: dados.destino,
          justificativa: dados.justificativa,
          observacao: dados.observacao,
          operacaoVinculadaId: dados.operacaoVinculadaId,
          chaveIdempotencia: dados.chaveIdempotencia,
          hashConteudo: dados.hashConteudo,
          disponivelAnterior: dados.disponivelAnterior,
          disponivelPosterior: dados.disponivelPosterior,
          atorUsuarioId: this.usuarioId,
        },
      });
      return contratoMovimento(movimento);
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência já utilizada.',
        );
      throw error;
    }
  }

  async consultarSaldo(produtoId: string) {
    const produto = await this.tx.produto.findFirst({
      where: {
        id: produtoId,
        empresaId: this.empresaId,
        filialId: this.filialId,
        excluidoEm: null,
      },
      select: { id: true },
    });
    if (!produto)
      throw new ApplicationError('NOT_FOUND', 'Produto não encontrado.');
    const saldos = await this.tx.saldoEstoque.findMany({
      where: { empresaId: this.empresaId, filialId: this.filialId, produtoId },
    });
    const porClassificacao = new Map(
      saldos.map((saldo) => [saldo.classificacao, saldo]),
    );
    return CLASSIFICACOES.map((classificacao) => {
      const saldo = porClassificacao.get(classificacao);
      if (!saldo)
        return {
          produtoId,
          classificacao,
          disponivel: 0,
          reservado: 0,
          emTransito: 0,
          atualizadoEm: null,
        };
      return contratoSaldo(saldo);
    });
  }

  async listarSaldos(busca: BuscaSaldos): Promise<PaginaSaldos> {
    if (busca.paraVenda) {
      if (busca.classificacao === 'PROPRIO_TERCEIRO')
        return {
          itens: [],
          total: 0,
          pagina: busca.pagina,
          limite: busca.limite,
        };
      return paginaDisponivel<PaginaSaldos['itens'][number]>(
        this.tx,
        busca,
        Prisma.sql`
        SELECT produto_id AS "produtoId",jsonb_build_object('id',produto_id,'nome',nome,'codigoBarras',codigo_barras) AS produto,
          'PROPRIO_LOJA' AS classificacao, sum(disponivel) AS disponivel, sum(quantidade) AS fisico,
          sum(reservado) AS reservado,0 AS "emTransito",NULL AS "atualizadoEm"
          ${busca.localId ? Prisma.sql`,local_id AS "localId",descricao AS local` : Prisma.empty}
        FROM (${locaisDisponiveis(this.empresaId, this.filialId, !busca.localId)}) d WHERE true
        ${busca.produtoId ? Prisma.sql`AND produto_id=${busca.produtoId}::uuid` : Prisma.empty}
        ${busca.localId ? Prisma.sql`AND local_id=${busca.localId}::uuid` : Prisma.empty}
        GROUP BY produto_id,nome,codigo_barras
        ${busca.localId ? Prisma.sql`,local_id,descricao` : Prisma.empty}
      `,
        Prisma.sql`produto->>'nome',"produtoId"`,
      );
    }
    if (busca.localId) {
      return paginaDisponivel<PaginaSaldos['itens'][number]>(
        this.tx,
        busca,
        Prisma.sql`
        SELECT p.id AS "produtoId",jsonb_build_object('id',p.id,'nome',p.nome,'codigoBarras',p.codigo_barras) AS produto,
          sl.local_id AS "localId",l.descricao AS local,'PROPRIO_LOJA' AS classificacao, sl.quantidade AS fisico,
          sl.quantidade-reservado AS disponivel, reservado,0 AS "emTransito",NULL AS "atualizadoEm"
        FROM public.saldos_locais sl JOIN public.produtos p ON p.id=sl.produto_id
        JOIN public.locais_estoque l ON l.id=sl.local_id ${reservaLocal}
        WHERE sl.empresa_id=${this.empresaId}::uuid AND sl.filial_id=${this.filialId}::uuid
          AND sl.local_id=${busca.localId}::uuid AND p.excluido_em IS NULL
          ${busca.classificacao === 'PROPRIO_TERCEIRO' ? Prisma.sql`AND false` : Prisma.empty}
          ${busca.produtoId ? Prisma.sql`AND p.id=${busca.produtoId}::uuid` : Prisma.empty}
        `,
        Prisma.sql`produto->>'nome',"produtoId"`,
      );
    }
    const where: Prisma.SaldoEstoqueWhereInput = {
      empresaId: this.empresaId,
      filialId: this.filialId,
      produto: { is: { excluidoEm: null } },
    };
    if (busca.produtoId) where.produtoId = busca.produtoId;
    if (busca.classificacao) where.classificacao = busca.classificacao;
    const itens = await this.tx.saldoEstoque.findMany({
      where,
      include: {
        produto: { select: { id: true, nome: true, codigoBarras: true } },
      },
      orderBy: [
        { produto: { nome: 'asc' } },
        { produtoId: 'asc' },
        { classificacao: 'asc' },
      ],
      skip: (busca.pagina - 1) * busca.limite,
      take: busca.limite,
    });
    const total = await this.tx.saldoEstoque.count({ where });
    return {
      itens: itens.map((item) => ({
        ...contratoSaldo(item),
        fisico: item.quantidadeDisponivel + item.quantidadeReservada,
        produto: item.produto,
      })),
      total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }

  async listarMovimentos(busca: BuscaMovimentos): Promise<PaginaMovimentos> {
    const where: Prisma.MovimentoEstoqueWhereInput = {
      empresaId: this.empresaId,
      filialId: this.filialId,
    };
    if (busca.produtoId) where.produtoId = busca.produtoId;
    if (busca.localId) where.localId = busca.localId;
    if (busca.tipo) where.tipo = busca.tipo;
    if (busca.classificacao) where.classificacao = busca.classificacao;
    const itens = await this.tx.movimentoEstoque.findMany({
      where,
      include: {
        local: { select: { descricao: true } },
        produto: { select: { id: true, nome: true, codigoBarras: true } },
      },
      orderBy: [{ ocorridoEm: 'desc' }, { id: 'desc' }],
      skip: (busca.pagina - 1) * busca.limite,
      take: busca.limite,
    });
    const total = await this.tx.movimentoEstoque.count({ where });
    const autores = itens.length
      ? await this.tx.$queryRaw<{ id: string; responsavel: string }[]>`
          SELECT m.id,
            coalesce(public.korus_estoque_movimento_responsavel(m.id), 'Responsável indisponível') AS responsavel
          FROM public.movimentos_estoque AS m
          WHERE m.empresa_id = ${this.empresaId}::uuid
            AND m.filial_id = ${this.filialId}::uuid
            AND m.id IN (${Prisma.join(itens.map((item) => Prisma.sql`${item.id}::uuid`))})`
      : [];
    const nomes = new Map(
      autores.map((autor) => [autor.id, autor.responsavel]),
    );
    const referenciasOcultas = new Set<string>();
    if (!this.ordensServicoHabilitadas) {
      const ids = [...new Set(itens.flatMap(({ operacaoVinculadaId }) =>
        operacaoVinculadaId ? [operacaoVinculadaId] : [],
      ))];
      if (ids.length) {
        const referencias = await this.tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM unnest(${ids}::uuid[]) AS operacoes(id)
          WHERE public.korus_estoque_operacao_vinculada_os(id)`;
        for (const { id } of referencias) referenciasOcultas.add(id);
      }
    }
    return {
      itens: itens.map((item) => {
        const vendaOculta = !this.vendasHabilitadas && !!(item.vendaId || item.inspecaoVendaId);
        const osOculta = !!item.operacaoVinculadaId && referenciasOcultas.has(item.operacaoVinculadaId);
        const projetado = vendaOculta || osOculta
          ? { ...item, vendaId: null, itemVendaId: null, operacaoVinculadaId: null,
              origem: null, destino: null, justificativa: null, observacao: null }
          : item;
        return {
          ...movimentoPublico(contratoMovimento(projetado)),
          justificativa: projetado.justificativa === null
            ? null
            : minimizeAuditText(projetado.justificativa),
          observacao: projetado.observacao === null
            ? null
            : minimizeAuditText(projetado.observacao),
          local: item.local?.descricao ?? null,
          responsavel: nomes.get(item.id) ?? 'Responsável indisponível',
        };
      }),
      total,
      pagina: busca.pagina,
      limite: busca.limite,
    };
  }
}

@Injectable()
export class PrismaEstoqueRepository extends EstoqueRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: EstoqueTransaction) => Promise<T>,
    paraVenda = false,
  ) {
    if (context.scope !== 'FILIAL') {
      throw new ApplicationError(
        'AUTHORIZATION',
        'A operação exige contexto de filial autorizado.',
      );
    }
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('ESTOQUE');
      if (paraVenda) await modulos.exigirCapacidade('VENDAS_CAIXA');
      const vendasHabilitadas = await modulos.possuiCapacidade('VENDAS_CAIXA');
      const ordensServicoHabilitadas = await modulos.possuiCapacidade('ORDENS_SERVICO');
      return operation(
        new PrismaEstoqueTransaction(
          tx,
          context.empresaId,
          context.filialId,
          context.usuarioId,
          this.audit,
          vendasHabilitadas,
          ordensServicoHabilitadas,
        ),
      );
    });
    return context.access === 'READ_WRITE'
      ? this.transactions.write(context, op)
      : this.transactions.read(context, op);
  }
}
