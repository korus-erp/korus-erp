import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { AuditValue } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  MEIOS_PAGAMENTO,
  type ContagemCaixa,
  type MeioPagamento,
} from './caixa.js';
import {
  CaixaRepository,
  type CaixaFechamentoPersistido,
  type CaixaMovimentoPersistido,
  type CaixaPersistido,
  type CaixaTransaction,
  type CaixaPagamentoOsParticipant,
  type CaixaPagamentoVendaParticipant,
  type DadosPagamentoOsCaixa,
  type DadosPagamentoVendaCaixa,
  type ComandoCaixaPersistido,
  type DadosChaveCaixa,
  type DadosCriacaoCaixa,
  type DadosFechamentoCaixa,
  type DadosMovimentoCaixa,
  type FiltroCaixas,
  type TotaisEsperadosCaixa,
} from './caixa.repository.js';

const CAIXA_INCLUDE = {
  movimentos: {
    include: {
      estornos: {
        select: { operacaoId: true, pagamentoId: true, movimentoOriginalId: true },
      },
    },
    orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
  },
  fechamento: { include: { contagens: true } },
} satisfies Prisma.CaixaInclude;

const FECHAMENTO_INCLUDE = {
  contagens: true,
} satisfies Prisma.CaixaFechamentoInclude;

type MovimentoRow = Prisma.CaixaMovimentoGetPayload<object> & {
  estornos?: NonNullable<CaixaMovimentoPersistido['estorno']>[];
};
type FechamentoRow = Prisma.CaixaFechamentoGetPayload<{
  include: typeof FECHAMENTO_INCLUDE;
}>;
type CaixaBasicoRow = {
  id: string;
  empresaId: string;
  filialId: string;
  abertaPor: string;
  abertaEm: Date;
  fechadoEm: Date | null;
  fundoInicial: Prisma.Decimal;
  movimentos?: MovimentoRow[];
  fechamento?: FechamentoRow | null;
};

function mapearMovimento(movimento: MovimentoRow): CaixaMovimentoPersistido {
  return {
    id: movimento.id,
    empresaId: movimento.empresaId,
    filialId: movimento.filialId,
    caixaId: movimento.caixaId,
    osId: movimento.osId,
    ...(movimento.estornos?.[0] ? { estorno: movimento.estornos[0] } : {}),
    ...(movimento.vendaId ? { vendaId: movimento.vendaId } : {}),
    tipo: movimento.tipo,
    meio: movimento.meio,
    valor: movimento.valor.toFixed(2),
    motivo: movimento.motivo,
    atorUsuarioId: movimento.atorUsuarioId,
    ocorridoEm: movimento.ocorridoEm,
  };
}

function mapearContagens(rows: FechamentoRow['contagens']): ContagemCaixa {
  const result = {} as ContagemCaixa;
  for (const row of rows) {
    result[row.meio] = {
      esperado: row.esperado.toFixed(2),
      contado: row.contado.toFixed(2),
      diferenca: row.diferenca.toFixed(2),
    };
  }
  if (MEIOS_PAGAMENTO.some((meio) => result[meio] === undefined))
    throw new ApplicationError(
      'INTERNAL',
      'Fechamento persistido sem todas as contagens.',
    );
  return result;
}

function mapearFechamento(
  fechamento: FechamentoRow,
): CaixaFechamentoPersistido {
  return {
    id: fechamento.id,
    empresaId: fechamento.empresaId,
    filialId: fechamento.filialId,
    caixaId: fechamento.caixaId,
    fechadoPor: fechamento.fechadoPor,
    fechadoEm: fechamento.fechadoEm,
    contagens: mapearContagens(fechamento.contagens),
  };
}

function mapearCaixa(caixa: CaixaBasicoRow): CaixaPersistido {
  return {
    id: caixa.id,
    empresaId: caixa.empresaId,
    filialId: caixa.filialId,
    abertaPor: caixa.abertaPor,
    abertaEm: caixa.abertaEm,
    fechadoEm: caixa.fechadoEm,
    fundoInicial: caixa.fundoInicial.toFixed(2),
    movimentos: (caixa.movimentos ?? []).map(mapearMovimento),
    fechamento:
      caixa.fechamento === undefined || caixa.fechamento === null
        ? null
        : mapearFechamento(caixa.fechamento),
  };
}

function mapearComando(
  command: Prisma.ChaveCaixaGetPayload<object>,
): ComandoCaixaPersistido {
  const resultado = command.resultado;
  if (
    resultado === null ||
    resultado === undefined ||
    Array.isArray(resultado) ||
    typeof resultado !== 'object'
  )
    throw new ApplicationError(
      'INTERNAL',
      'Resultado idempotente persistido inválido.',
    );
  return {
    tipo: command.tipo,
    hashConteudo: command.hashConteudo,
    atorUsuarioId: command.atorUsuarioId,
    filialId: command.filialId,
    caixaId: command.caixaId,
    resultado: mapearResultado(resultado),
  };
}

function mapearValorAuditoria(value: Prisma.JsonValue | undefined): AuditValue {
  if (value === undefined)
    throw new ApplicationError(
      'INTERNAL',
      'Resultado idempotente persistido inválido.',
    );
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
    return value;
  if (Array.isArray(value)) return value.map(mapearValorAuditoria);
  return Object.fromEntries(
    Object.entries(value).map(([field, item]) => [
      field,
      mapearValorAuditoria(item),
    ]),
  );
}

function mapearResultado(value: Prisma.JsonValue): {
  [field: string]: AuditValue;
} {
  if (!value || Array.isArray(value) || typeof value !== 'object')
    throw new ApplicationError(
      'INTERNAL',
      'Resultado idempotente persistido inválido.',
    );
  return Object.fromEntries(
    Object.entries(value).map(([field, item]) => [
      field,
      mapearValorAuditoria(item),
    ]),
  );
}

export class PrismaCaixaTransaction implements CaixaPagamentoOsParticipant, CaixaPagamentoVendaParticipant {
  readonly auditoria;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    private readonly usuarioId: string,
    audit: PrismaAuditRepositoryFactory,
    private readonly ordensServicoHabilitadas = false,
  ) {
    this.auditoria = audit.forTransaction(tx);
  }

  async bloquearChaveIdempotencia(chave: string): Promise<void> {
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

  async buscarComando(chave: string) {
    const command = await this.tx.chaveCaixa.findUnique({
      where: {
        empresaId_chaveIdempotencia: {
          empresaId: this.empresaId,
          chaveIdempotencia: chave,
        },
      },
    });
    return command ? mapearComando(command) : null;
  }

  async criarChave(dados: DadosChaveCaixa): Promise<void> {
    try {
      await this.tx.chaveCaixa.create({
        data: {
          empresaId: this.empresaId,
          chaveIdempotencia: dados.chaveIdempotencia,
          filialId: dados.filialId,
          caixaId: dados.caixaId,
          tipo: dados.tipo,
          hashConteudo: dados.hashConteudo,
          atorUsuarioId: this.usuarioId,
        },
      });
    } catch (error) {
      // A única unicidade desse INSERT é a chave por empresa; não revela a filial.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência reutilizada com conteúdo incompatível.',
        );
      throw error;
    }
  }

  async gravarResultado(
    chave: string,
    resultado: ComandoCaixaPersistido['resultado'],
  ): Promise<void> {
    await this.tx.chaveCaixa.update({
      where: {
        empresaId_chaveIdempotencia: {
          empresaId: this.empresaId,
          chaveIdempotencia: chave,
        },
      },
      data: { resultado },
    });
  }

  async criarCaixa(dados: DadosCriacaoCaixa) {
    const caixa = await this.tx.caixa.create({
      data: {
        id: dados.id,
        empresaId: this.empresaId,
        filialId: this.filialId,
        abertaPor: this.usuarioId,
        fundoInicial: new Prisma.Decimal(dados.fundoInicial),
      },
    });
    return mapearCaixa(caixa);
  }

  async criarMovimento(dados: DadosMovimentoCaixa) {
    const movimento = await this.tx.caixaMovimento.create({
      data: {
        id: dados.id,
        empresaId: this.empresaId,
        filialId: this.filialId,
        caixaId: dados.caixaId,
        tipo: dados.tipo,
        meio: 'DINHEIRO',
        valor: new Prisma.Decimal(dados.valor),
        motivo: dados.motivo,
        chaveIdempotencia: dados.chaveIdempotencia,
        atorUsuarioId: this.usuarioId,
      },
    });
    return mapearMovimento(movimento);
  }

  registrarPagamentoVenda(dados: DadosPagamentoVendaCaixa) {
    return this.movimentarVenda(dados);
  }

  registrarEstornoVenda(dados: DadosPagamentoVendaCaixa, operacaoId: string) {
    return this.movimentarVenda(dados, operacaoId);
  }

  private async movimentarVenda(dados: DadosPagamentoVendaCaixa, operacaoId?: string) {
    const { pagamentoId, hashConteudo, ...movimento } = dados;
    const { chaveIdempotencia, caixaId, vendaId } = movimento;
    const tipo = operacaoId ? 'ESTORNO_VENDA' : 'PAGAMENTO_VENDA';
    await this.criarChave({
      tipo, chaveIdempotencia, hashConteudo, caixaId, filialId: this.filialId,
    });
    const { id: movimentoId } = await this.tx.caixaMovimento.create({
      data: {
        ...movimento,
        empresaId: this.empresaId,
        filialId: this.filialId,
        atorUsuarioId: this.usuarioId,
        tipo,
      },
      select: { id: true },
    });
    await this.gravarResultado(chaveIdempotencia, {
      pagamentoId, movimentoId, vendaId,
      ...(operacaoId ? { operacaoId } : {}),
    });
    return movimentoId;
  }

  registrarPagamentoOs(dados: DadosPagamentoOsCaixa) {
    return this.gravarMovimentoOs({ ...dados, tipo: 'PAGAMENTO_OS' });
  }

  registrarCompensacaoOs(dados: DadosPagamentoOsCaixa & { tipo: 'DEVOLUCAO_OS' | 'RETIFICACAO_OS' }) {
    return this.gravarMovimentoOs(dados);
  }

  private async gravarMovimentoOs(dados: DadosPagamentoOsCaixa & { tipo: 'PAGAMENTO_OS' | 'DEVOLUCAO_OS' | 'RETIFICACAO_OS' }) {
    const movimento = await this.tx.caixaMovimento.create({
      data: {
        ...dados,
        empresaId: this.empresaId,
        filialId: this.filialId,
        atorUsuarioId: this.usuarioId,
        valor: new Prisma.Decimal(dados.valor),
      },
    });
    return mapearMovimento(movimento);
  }

  async saldoDinheiro(caixaId: string): Promise<string> {
    const [row] = await this.tx.$queryRaw<Array<{ saldo: string }>>`
      SELECT COALESCE(SUM(
        CASE
          WHEN tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') AND meio = 'DINHEIRO' THEN valor
          WHEN tipo IN ('SANGRIA', 'ESTORNO_VENDA', 'DEVOLUCAO_OS', 'RETIFICACAO_OS') AND meio = 'DINHEIRO' THEN -valor
          ELSE 0
        END
      ), 0)::TEXT AS saldo
      FROM public.caixa_movimentos
      WHERE empresa_id = ${this.empresaId}::UUID
        AND filial_id = ${this.filialId}::UUID
        AND caixa_id = ${caixaId}::UUID
    `;
    if (!row)
      throw new ApplicationError('INTERNAL', 'Saldo de caixa indisponível.');
    const [inteiro, decimal = ''] = row.saldo.split('.');
    return `${inteiro}.${(decimal + '00').slice(0, 2)}`;
  }

  async calcularTotaisEsperados(
    caixaId: string,
  ): Promise<TotaisEsperadosCaixa> {
    const rows = await this.tx.$queryRaw<
      Array<{ meio: MeioPagamento; esperado: string }>
    >`
      SELECT meio::TEXT AS meio,
        COALESCE(SUM(
          CASE
            WHEN tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') THEN valor
            WHEN tipo IN ('SANGRIA', 'ESTORNO_VENDA', 'DEVOLUCAO_OS', 'RETIFICACAO_OS') THEN -valor
            ELSE 0
          END
        ), 0)::TEXT AS esperado
      FROM public.caixa_movimentos
      WHERE empresa_id = ${this.empresaId}::UUID
        AND filial_id = ${this.filialId}::UUID
        AND caixa_id = ${caixaId}::UUID
      GROUP BY meio
    `;
    const result = Object.fromEntries(
      MEIOS_PAGAMENTO.map((meio) => [meio, '0.00']),
    ) as TotaisEsperadosCaixa;
    for (const row of rows) {
      const inteiro = row.esperado.includes('.')
        ? row.esperado.split('.')[0]
        : row.esperado;
      const decimal = row.esperado.includes('.')
        ? row.esperado.split('.')[1]
        : '00';
      result[row.meio] = `${inteiro}.${(decimal + '00').slice(0, 2)}`;
    }
    return result;
  }

  async bloquearCaixaAberto(caixaId: string): Promise<void> {
    try {
      await this.tx.$queryRaw`SELECT public.korus_caixa_bloquear_aberto(
        ${this.empresaId}::UUID, ${this.filialId}::UUID, ${caixaId}::UUID)`;
    } catch (error) {
      const meta =
        error instanceof Prisma.PrismaClientKnownRequestError
          ? (error.meta as
              | { driverAdapterError?: { cause?: { originalCode?: string } } }
              | undefined)
          : undefined;
      if (meta?.driverAdapterError?.cause?.originalCode === 'PCA01')
        throw new ApplicationError(
          'CONFLICT',
          'Caixa não encontrado ou fechado.',
        );
      throw error;
    }
  }

  async listarAbertos() {
    const caixas = await this.tx.caixa.findMany({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        fechadoEm: null,
      },
      orderBy: [{ abertaEm: 'asc' }, { id: 'asc' }],
    });
    return caixas.map(mapearCaixa);
  }

  async listarPagina({ estado, pagina, limite }: FiltroCaixas) {
    const where: Prisma.CaixaWhereInput = {
      empresaId: this.empresaId,
      filialId: this.filialId,
      ...(estado === 'ABERTO' ? { fechadoEm: null } : {}),
      ...(estado === 'FECHADO' ? { fechadoEm: { not: null } } : {}),
    };
    const [caixas, total] = await Promise.all([
      this.tx.caixa.findMany({
        where,
        orderBy: [{ abertaEm: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * limite,
        take: limite,
      }),
      this.tx.caixa.count({ where }),
    ]);
    const receitas = await this.tx.$queryRaw<{ id: string; total: Prisma.Decimal }[]>`
      SELECT caixa_id AS id, sum(CASE WHEN tipo='ESTORNO_VENDA' THEN -valor ELSE valor END) AS total
      FROM public.caixa_movimentos WHERE empresa_id=${this.empresaId}::uuid AND filial_id=${this.filialId}::uuid
      AND caixa_id=ANY(${caixas.map((c) => c.id)}::uuid[]) AND tipo IN ('PAGAMENTO_VENDA','ESTORNO_VENDA')
      GROUP BY caixa_id`;
    const liquidos = new Map(receitas.map((r) => [r.id, r.total.toFixed(2)]));
    return {
      itens: caixas.map((c) => ({
        ...mapearCaixa(c),
        vendasLiquidas: liquidos.get(c.id) ?? '0.00',
      })),
      total,
    };
  }

  async consultar(caixaId: string) {
    const caixa = await this.tx.caixa.findFirst({
      where: {
        id: caixaId,
        empresaId: this.empresaId,
        filialId: this.filialId,
      },
      include: CAIXA_INCLUDE,
    });
    if (!caixa)
      throw new ApplicationError('NOT_FOUND', 'Caixa não encontrado.');
    const mapeado = mapearCaixa(caixa);
    if (!this.ordensServicoHabilitadas) {
      return {
        ...mapeado,
        movimentos: mapeado.movimentos.map((movimento) => ({
          ...movimento,
          osId: null,
          motivo: movimento.osId ? null : movimento.motivo,
        })),
      };
    }
    const pagamentos = mapeado.movimentos.filter(movimento => movimento.tipo === 'PAGAMENTO_OS').map(movimento => movimento.id);
    if (mapeado.fechadoEm === null || !pagamentos.length) return mapeado;
    const retificacoes = await this.tx.ordemServicoEventoFinanceiro.findMany({
      where: { empresaId: this.empresaId, filialId: this.filialId, tipo: 'RETIFICAR_PAGAMENTO', movimentoId: null, pagamentoId: { in: pagamentos } },
      orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
      select: { id: true, osId: true, pagamentoId: true, valor: true, ocorridoEm: true },
    });
    return { ...mapeado, ...(retificacoes.length ? {
      retificacoesOs: retificacoes.map(retificacao => ({ ...retificacao, pagamentoId: retificacao.pagamentoId!, valor: retificacao.valor!.toFixed(2) })),
    } : {}) };
  }

  async nomesResponsaveis(caixaId: string) {
    const atores = await this.tx.$queryRaw<Array<{ atorUsuarioId: string; nome: string }>>`
      SELECT "atorUsuarioId", nome
      FROM public.korus_caixa_nomes_responsaveis(${caixaId}::UUID)
    `;
    return new Map(atores.map(({ atorUsuarioId, nome }) => [atorUsuarioId, nome]));
  }

  async criarFechamento(dados: DadosFechamentoCaixa) {
    const closure = await this.tx.caixaFechamento.create({
      data: {
        id: dados.id,
        empresaId: this.empresaId,
        filialId: this.filialId,
        caixaId: dados.caixaId,
        chaveIdempotencia: dados.chaveIdempotencia,
        fechadoPor: this.usuarioId,
        contagens: {
          create: MEIOS_PAGAMENTO.map((meio) => ({
            meio,
            esperado: new Prisma.Decimal(
              dados.contagensCalculadas[meio].esperado,
            ),
            contado: new Prisma.Decimal(
              dados.contagensCalculadas[meio].contado,
            ),
            diferenca: new Prisma.Decimal(
              dados.contagensCalculadas[meio].diferenca,
            ),
          })),
        },
      },
      include: FECHAMENTO_INCLUDE,
    });
    return mapearFechamento(closure);
  }
}

@Injectable()
export class PrismaCaixaRepository extends CaixaRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: CaixaTransaction) => Promise<T>,
    options?: { consistentSnapshot: true },
  ) {
    if (context.scope !== 'FILIAL') {
      throw new ApplicationError(
        'AUTHORIZATION',
        'A operação exige contexto de filial autorizado.',
      );
    }
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('VENDAS_CAIXA');
      const ordensServicoHabilitadas = await modulos.possuiCapacidade('ORDENS_SERVICO');
      return operation(
        new PrismaCaixaTransaction(
          tx,
          context.empresaId,
          context.filialId,
          context.usuarioId,
          this.audit,
          ordensServicoHabilitadas,
        ),
      );
    });
    if (options?.consistentSnapshot)
      return this.transactions.read(context, op, { sqlReadOnly: true, consistentSnapshot: true });
    return context.access === 'READ_WRITE'
      ? this.transactions.write(context, op)
      : this.transactions.read(context, op);
  }
}
