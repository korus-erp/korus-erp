import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import type { OrdemServicoSituacao } from './estados.js';
import {
  OrdensServicoRepository,
  type DadosCriacaoOrdemServico,
  type DadosCriacaoProposta,
  type OrdemServicoPersistida,
  type OrdemServicoTransaction,
  type PropostaPersistida,
} from './ordens-servico.repository.js';

const ORDEM_SERVICO_INCLUDE = {
  identificadores: { orderBy: [{ tipo: 'asc' }, { valor: 'asc' }] },
  checklistItens: { orderBy: { sequencia: 'asc' } },
  custodiaEventos: { orderBy: { ocorridoEm: 'asc' } },
  recibos: { orderBy: { versao: 'desc' }, take: 1 },
} satisfies Prisma.OrdemServicoInclude;

const PROPOSTA_INCLUDE = {
  itens: { orderBy: { sequencia: 'asc' } },
  os: { select: { situacao: true } },
} satisfies Prisma.OrdemServicoPropostaInclude;

type OrdemServicoRow = Prisma.OrdemServicoGetPayload<{
  include: typeof ORDEM_SERVICO_INCLUDE;
}>;

type PropostaRow = Prisma.OrdemServicoPropostaGetPayload<{
  include: typeof PROPOSTA_INCLUDE;
}>;

function mapearOrdemServico(os: OrdemServicoRow): OrdemServicoPersistida {
  return {
    id: os.id,
    empresaId: os.empresaId,
    filialId: os.filialId,
    situacao: os.situacao,
    motivoEncerramento: os.motivoEncerramento,
    cliente: {
      cpf: os.cpf,
      nome: os.nome,
      telefone: os.telefone,
    },
    aparelho: {
      marca: os.marca,
      modelo: os.modelo,
      cor: os.cor,
      identificadores: os.identificadores.map((identificador) => ({
        tipo: identificador.tipo,
        valor: identificador.valor,
      })),
    },
    defeitoRelatado: os.defeitoRelatado,
    checklist: os.checklistItens.map((item) => ({
      item: item.item,
      condicao: item.condicao,
      observacao: item.observacao,
    })),
    custodia: os.custodiaEventos.map((evento) => ({
      tipo: evento.tipo,
      observacao: evento.observacao,
      ocorridoEm: evento.ocorridoEm,
    })),
    recibo:
      os.recibos[0] === undefined
        ? null
        : {
            versao: os.recibos[0].versao,
            conteudo: os.recibos[0].conteudo,
            geradoEm: os.recibos[0].geradoEm,
          },
    chaveIdempotencia: os.chaveIdempotencia,
    hashConteudo: os.hashConteudo,
    atorUsuarioId: os.abertaPor,
    criadaEm: os.criadaEm,
    atualizadaEm: os.atualizadaEm,
  };
}

function mapearProposta(proposta: PropostaRow): PropostaPersistida {
  return {
    id: proposta.id,
    osId: proposta.osId,
    numeroVersao: proposta.numeroVersao,
    situacao: proposta.situacao,
    tipo: proposta.tipo,
    diagnostico: proposta.diagnostico,
    taxaDiagnostico:
      proposta.taxaDiagnostico === null
        ? null
        : {
            valor: proposta.taxaDiagnostico.toFixed(2),
            autorizadaPreviamente:
              proposta.taxaDiagnosticoAutorizadaPreviamente === true,
          },
    itens: proposta.itens.map((item) => ({
      descricao: item.descricao,
      quantidade: item.quantidade,
      valorUnitario: item.valorUnitario.toFixed(2),
    })),
    valorTotal: proposta.valorTotal.toFixed(2),
    condicoes: proposta.condicoes,
    condicoesGarantia: proposta.condicoesGarantia,
    criadaEm: proposta.criadaEm,
    chaveIdempotencia: proposta.chaveIdempotencia,
    hashConteudo: proposta.hashConteudo,
    publicadaPor: proposta.publicadaPor,
    ordemServicoSituacao: proposta.os.situacao,
  };
}

function chaveIdempotenciaDuplicada(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2002') return true;
  const driver = error.meta?.driverAdapterError as
    | {
        cause?: {
          originalCode?: string;
          constraint?: { index?: string };
        };
      }
    | undefined;
  return (
    error.code === 'P2010' &&
    driver?.cause?.originalCode === '23505' &&
    driver.cause.constraint?.index === 'chaves_os_pkey'
  );
}

/** Apenas infraestrutura: compor com o mesmo cliente/contexto da transação externa. */
export class PrismaOrdemServicoTransaction implements OrdemServicoTransaction {
  readonly auditoria;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    private readonly usuarioId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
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

  async buscarOrdemServicoPorChave(chave: string) {
    const os = await this.tx.ordemServico.findUnique({
      where: {
        empresaId_chaveIdempotencia: {
          empresaId: this.empresaId,
          chaveIdempotencia: chave,
        },
      },
      include: ORDEM_SERVICO_INCLUDE,
    });
    return os ? mapearOrdemServico(os) : null;
  }

  async criarOrdemServico(dados: DadosCriacaoOrdemServico) {
    try {
      const criada = await this.tx.ordemServico.create({
        data: {
          empresaId: this.empresaId,
          filialId: this.filialId,
          situacao: 'RECEBIDA',
          cpf: dados.cliente.cpf,
          nome: dados.cliente.nome,
          telefone: dados.cliente.telefone,
          marca: dados.aparelho.marca,
          modelo: dados.aparelho.modelo,
          cor: dados.aparelho.cor,
          defeitoRelatado: dados.defeitoRelatado,
          chaveIdempotencia: dados.chaveIdempotencia,
          hashConteudo: dados.hashConteudo,
          abertaPor: this.usuarioId,
          identificadores: {
            createMany: {
              data: dados.aparelho.identificadores.map((identificador) => ({
                empresaId: this.empresaId,
                filialId: this.filialId,
                tipo: identificador.tipo,
                valor: identificador.valor,
              })),
            },
          },
          checklistItens: {
            createMany: {
              data: dados.checklist.map((item, indice) => ({
                empresaId: this.empresaId,
                filialId: this.filialId,
                sequencia: indice + 1,
                item: item.item,
                condicao: item.condicao,
                observacao: item.observacao,
              })),
            },
          },
          custodiaEventos: {
            create: {
              empresaId: this.empresaId,
              filialId: this.filialId,
              tipo: 'RECEBIMENTO_FILIAL',
              responsavelUsuarioId: this.usuarioId,
            },
          },
          recibos: {
            create: {
              empresaId: this.empresaId,
              filialId: this.filialId,
              versao: dados.reciboVersao,
              conteudo: dados.reciboConteudo as Prisma.InputJsonValue,
              geradoPor: this.usuarioId,
            },
          },
        },
        include: ORDEM_SERVICO_INCLUDE,
      });
      return mapearOrdemServico(criada);
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência já utilizada.',
        );
      throw error;
    }
  }

  async buscarPropostaPorChave(chave: string) {
    const proposta = await this.tx.ordemServicoProposta.findUnique({
      where: {
        empresaId_chaveIdempotencia: {
          empresaId: this.empresaId,
          chaveIdempotencia: chave,
        },
      },
      include: PROPOSTA_INCLUDE,
    });
    return proposta ? mapearProposta(proposta) : null;
  }

  async bloquearOrdemServico(osId: string) {
    const linhas = await this.tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM public.ordens_servico
      WHERE id = ${osId}::UUID
        AND empresa_id = ${this.empresaId}::UUID
        AND filial_id = ${this.filialId}::UUID
      FOR UPDATE
    `;
    if (linhas.length === 0)
      throw new ApplicationError('NOT_FOUND', 'Ordem de serviço não encontrada.');
    const os = await this.tx.ordemServico.findUniqueOrThrow({
      where: { id: osId },
      include: ORDEM_SERVICO_INCLUDE,
    });
    return mapearOrdemServico(os);
  }

  async contarPropostas(osId: string) {
    return this.tx.ordemServicoProposta.count({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        osId,
      },
    });
  }

  async criarProposta(dados: DadosCriacaoProposta) {
    try {
      const criada = await this.tx.ordemServicoProposta.create({
        data: {
          empresaId: this.empresaId,
          filialId: this.filialId,
          osId: dados.osId,
          numeroVersao: dados.numeroVersao,
          situacao: dados.situacao,
          tipo: dados.tipo,
          diagnostico: dados.diagnostico,
          taxaDiagnostico:
            dados.taxaDiagnostico === null
              ? null
              : new Prisma.Decimal(dados.taxaDiagnostico.valor),
          taxaDiagnosticoAutorizadaPreviamente:
            dados.taxaDiagnostico?.autorizadaPreviamente ?? null,
          valorTotal: new Prisma.Decimal(dados.valorTotal),
          condicoes: dados.condicoes,
          condicoesGarantia: dados.condicoesGarantia,
          chaveIdempotencia: dados.chaveIdempotencia,
          hashConteudo: dados.hashConteudo,
          publicadaPor: this.usuarioId,
          itens: {
            createMany: {
              data: dados.itens.map((item, indice) => ({
                empresaId: this.empresaId,
                filialId: this.filialId,
                osId: dados.osId,
                sequencia: indice + 1,
                descricao: item.descricao,
                quantidade: item.quantidade,
                valorUnitario: new Prisma.Decimal(item.valorUnitario),
              })),
            },
          },
        },
        include: PROPOSTA_INCLUDE,
      });
      return mapearProposta(criada);
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência já utilizada.',
        );
      throw error;
    }
  }

  async atualizarSituacao(
    osId: string,
    situacaoAtual: OrdemServicoSituacao,
    situacaoNova: OrdemServicoSituacao,
  ) {
    const linhas = await this.tx.ordemServico.updateMany({
      where: {
        id: osId,
        empresaId: this.empresaId,
        filialId: this.filialId,
        situacao: situacaoAtual,
      },
      data: { situacao: situacaoNova },
    });
    if (linhas.count === 0)
      throw new ApplicationError(
        'CONFLICT',
        'A situação da OS não permite a publicação da proposta.',
      );
  }

  async consultarReciboAtual(osId: string) {
    const recibo = await this.tx.ordemServicoReciboEvento.findFirst({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        osId,
      },
      orderBy: { versao: 'desc' },
      select: { versao: true },
    });
    return recibo ? { versao: recibo.versao } : null;
  }

  async registrarRecibo(osId: string, versao: number, conteudo: unknown) {
    await this.tx.ordemServicoReciboEvento.create({
      data: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        osId,
        versao,
        conteudo: conteudo as Prisma.InputJsonValue,
        geradoPor: this.usuarioId,
      },
    });
  }
}

@Injectable()
export class PrismaOrdensServicoRepository extends OrdensServicoRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: OrdemServicoTransaction) => Promise<T>,
  ) {
    if (context.scope !== 'FILIAL') {
      throw new ApplicationError(
        'AUTHORIZATION',
        'A operação exige contexto de filial autorizado.',
      );
    }
    const op = prismaTransactionOperation((tx) =>
      operation(
        new PrismaOrdemServicoTransaction(
          tx,
          context.empresaId,
          context.filialId,
          context.usuarioId,
          this.audit,
        ),
      ),
    );
    return context.access === 'READ_WRITE'
      ? this.transactions.write(context, op)
      : this.transactions.read(context, op);
  }
}
