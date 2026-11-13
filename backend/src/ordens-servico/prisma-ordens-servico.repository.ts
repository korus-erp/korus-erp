import type { TerceirizacaoProposta } from './proposta.js';
import { PrismaCaixaTransaction } from '../caixa/prisma-caixa.repository.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import type { OrdemServicoSituacao, OsCustodiaEventoTipo } from './estados.js';
import {
  OrdensServicoRepository,
  type DadosCriacaoOrdemServico,
  type DadosCriacaoProposta,
  type FiltrosOrdensServico,
  type OrdemServicoDetalhePublico,
  type OrdemServicoPersistida,
  type OrdemServicoResumoPublico,
  type OrdemServicoTransaction,
  type PropostaPersistida,
  type ConsultaLink,
  type ResultadoDecisao,
  type ResultadoLinkEmitido,
} from './ordens-servico.repository.js';

const RESUMO_SELECT = {
  id: true,
  empresaId: true,
  filialId: true,
  situacao: true,
  motivoEncerramento: true,
  nome: true,
  marca: true,
  modelo: true,
  criadaEm: true,
  atualizadaEm: true,
  propostas: {
    orderBy: { numeroVersao: 'desc' },
    take: 1,
    select: {
      id: true,
      numeroVersao: true,
      situacao: true,
      valorTotal: true,
    },
  },
} satisfies Prisma.OrdemServicoSelect;

const DETALHE_SELECT = {
  id: true,
  empresaId: true,
  filialId: true,
  situacao: true,
  motivoEncerramento: true,
  tecnicoUsuarioId: true,
  tecnicoAtribuidoPor: true,
  tecnicoAtribuidoEm: true,
  cpf: true,
  nome: true,
  telefone: true,
  marca: true,
  modelo: true,
  cor: true,
  defeitoRelatado: true,
  checklistEstruturaVersao: true,
  criadaEm: true,
  atualizadaEm: true,
  identificadores: {
    orderBy: [{ tipo: 'asc' }, { valor: 'asc' }],
    select: { tipo: true, valor: true },
  },
  checklistItens: {
    orderBy: { sequencia: 'asc' },
    select: { item: true, condicao: true, observacao: true },
  },
  custodiaEventos: {
    orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
    select: { id: true, tipo: true, observacao: true, ocorridoEm: true },
  },
  custodiaTerceiroEventos: {
    orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
    select: { id: true, tipo: true, observacao: true, ocorridoEm: true },
  },
  propostas: {
    orderBy: { numeroVersao: 'asc' },
    select: {
      id: true,
      osId: true,
      numeroVersao: true,
      situacao: true,
      tipo: true,
      diagnostico: true,
      taxaDiagnostico: true,
      taxaDiagnosticoAutorizadaPreviamente: true,
      valorTotal: true,
      condicoes: true,
      condicoesGarantia: true,
      terceirizacoes: true,
      criadaEm: true,
      itens: {
        orderBy: { sequencia: 'asc' },
        select: { descricao: true, quantidade: true, valorUnitario: true },
      },
    },
  },
  recibos: {
    orderBy: { versao: 'asc' },
    select: { versao: true, conteudo: true, geradoEm: true },
  },
} satisfies Prisma.OrdemServicoSelect;

type ResumoRow = Prisma.OrdemServicoGetPayload<{
  select: typeof RESUMO_SELECT;
}>;
type DetalheRow = Prisma.OrdemServicoGetPayload<{
  select: typeof DETALHE_SELECT;
}>;

function mapearResumo(os: ResumoRow): OrdemServicoResumoPublico {
  const vigente = os.propostas[0];
  return {
    id: os.id,
    empresaId: os.empresaId,
    filialId: os.filialId,
    situacao: os.situacao,
    motivoEncerramento: os.motivoEncerramento,
    cliente: { nome: os.nome },
    aparelho: { marca: os.marca, modelo: os.modelo },
    criadaEm: os.criadaEm,
    atualizadaEm: os.atualizadaEm,
    propostaVigente: vigente
      ? {
          id: vigente.id,
          numeroVersao: vigente.numeroVersao,
          situacao: vigente.situacao,
          valorTotal: vigente.valorTotal.toFixed(2),
        }
      : null,
  };
}

function mapearDetalhe(os: DetalheRow): OrdemServicoDetalhePublico {
  const propostas = os.propostas.map((proposta) => ({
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
    terceirizacoes: (proposta.terceirizacoes ?? []) as TerceirizacaoProposta[],
    criadaEm: proposta.criadaEm,
  }));
  const recibos = os.recibos.map((recibo) => ({
    versao: recibo.versao,
    conteudo: recibo.conteudo,
    geradoEm: recibo.geradoEm,
  }));
  return {
    id: os.id,
    empresaId: os.empresaId,
    filialId: os.filialId,
    situacao: os.situacao,
    motivoEncerramento: os.motivoEncerramento,
    tecnicoUsuarioId: os.tecnicoUsuarioId,
    tecnicoAtribuidoPor: os.tecnicoAtribuidoPor,
    tecnicoAtribuidoEm: os.tecnicoAtribuidoEm,
    cliente: { cpf: os.cpf, nome: os.nome, telefone: os.telefone },
    aparelho: {
      marca: os.marca,
      modelo: os.modelo,
      cor: os.cor,
      identificadores: os.identificadores,
    },
    defeitoRelatado: os.defeitoRelatado,
    checklistEstruturaVersao: os.checklistEstruturaVersao,
    checklist: os.checklistItens,
    custodia: custodiaOrdenada(
      os.custodiaEventos,
      os.custodiaTerceiroEventos,
    ),
    recibo: recibos.at(-1) ?? null,
    recibos,
    propostas,
    propostaVigente: propostas.at(-1) ?? null,
    criadaEm: os.criadaEm,
    atualizadaEm: os.atualizadaEm,
  };
}

function resultadoSql<T>(resultado: unknown): T {
  if (!resultado || typeof resultado !== 'object')
    throw new ApplicationError('NOT_FOUND', 'Link ou proposta indisponível.');
  const valor = resultado as Record<string, unknown>;
  if (valor.erro === 'INVALID')
    throw new ApplicationError('NOT_FOUND', 'Link ou proposta indisponível.');
  if (valor.erro === 'CONFLICT')
    throw new ApplicationError('CONFLICT', 'A operação não é permitida no estado atual.');
  if (valor.erro === 'VALIDATION')
    throw new ApplicationError('VALIDATION', 'Decisão inválida.');
  return resultado as T;
}

const ORDEM_SERVICO_INCLUDE = {
  identificadores: { orderBy: [{ tipo: 'asc' }, { valor: 'asc' }] },
  checklistItens: { orderBy: { sequencia: 'asc' } },
  custodiaEventos: { orderBy: { ocorridoEm: 'asc' } },
  custodiaTerceiroEventos: { orderBy: { ocorridoEm: 'asc' } },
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

function custodiaOrdenada(
  recebimentos: {
    id: string;
    tipo: OrdemServicoPersistida['custodia'][number]['tipo'];
    observacao: string | null;
    ocorridoEm: Date;
  }[],
  eventosTerceirizados: {
    id: string;
    tipo: OrdemServicoPersistida['custodia'][number]['tipo'];
    observacao: string | null;
    ocorridoEm: Date;
  }[],
) {
  return [...recebimentos, ...eventosTerceirizados]
    .sort(
      (a, b) =>
        a.ocorridoEm.getTime() - b.ocorridoEm.getTime() ||
        a.id.localeCompare(b.id),
    )
    .map(({ tipo, observacao, ocorridoEm }) => ({
      tipo,
      observacao,
      ocorridoEm,
    }));
}

function mapearOrdemServico(os: OrdemServicoRow): OrdemServicoPersistida {
  return {
    id: os.id,
    empresaId: os.empresaId,
    filialId: os.filialId,
    situacao: os.situacao,
    motivoEncerramento: os.motivoEncerramento,
    tecnicoUsuarioId: os.tecnicoUsuarioId,
    tecnicoAtribuidoPor: os.tecnicoAtribuidoPor,
    tecnicoAtribuidoEm: os.tecnicoAtribuidoEm,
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
    checklistEstruturaVersao: os.checklistEstruturaVersao,
    checklist: os.checklistItens.map((item) => ({
      item: item.item,
      condicao: item.condicao,
      observacao: item.observacao,
    })),
    custodia: custodiaOrdenada(
      os.custodiaEventos,
      os.custodiaTerceiroEventos,
    ),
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
    terceirizacoes: (proposta.terceirizacoes ?? []) as TerceirizacaoProposta[],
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
  readonly caixa;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    private readonly usuarioId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
    this.caixa = new PrismaCaixaTransaction(tx, empresaId, filialId, usuarioId, audit);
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
                tipo: identificador.tipo,
                valor: identificador.valor,
              })),
            },
          },
          checklistItens: {
            createMany: {
              data: dados.checklist.map((item, indice) => ({
                sequencia: indice + 1,
                item: item.item,
                condicao: item.condicao,
                observacao: item.observacao,
              })),
            },
          },
          custodiaEventos: {
            create: {
              tipo: 'RECEBIMENTO_FILIAL',
              ocorridoEm: dados.recebidaEm,
              responsavelUsuarioId: this.usuarioId,
            },
          },
          recibos: {
            create: {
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
      SELECT public.korus_os_bloquear_para_recebimento(
        ${this.empresaId}::UUID, ${this.filialId}::UUID, ${osId}::UUID) AS id
    `;
    if (!linhas[0]?.id)
      throw new ApplicationError(
        'NOT_FOUND',
        'Ordem de serviço não encontrada.',
      );
    const os = await this.tx.ordemServico.findUniqueOrThrow({
      where: { id: osId },
      include: ORDEM_SERVICO_INCLUDE,
    });
    return mapearOrdemServico(os);
  }

  async tecnicoEstaAtribuido(osId: string, usuarioId: string) {
    const os = await this.tx.ordemServico.findFirst({
      where: {
        id: osId,
        empresaId: this.empresaId,
        filialId: this.filialId,
        tecnicoUsuarioId: usuarioId,
      },
      select: { id: true },
    });
    return os !== null;
  }

  async consultarUsuarioParaTecnico(input: {
    usuarioId: string;
    empresaId: string;
    filialId: string;
  }) {
    const usuario = await this.tx.usuario.findUnique({
      where: { id: input.usuarioId },
      select: {
        id: true,
        perfil: true,
        empresaId: true,
        filialId: true,
        estado: true,
        habilitada: true,
      },
    });
    if (!usuario) return null;
    if (
      usuario.perfil !== 'OPERACIONAL' ||
      usuario.estado !== 'ATIVA' ||
      !usuario.habilitada ||
      usuario.empresaId !== input.empresaId ||
      usuario.filialId !== input.filialId
    )
      return null;
    return {
      id: usuario.id,
      perfil: 'OPERACIONAL' as const,
      empresaId: usuario.empresaId,
      filialId: usuario.filialId,
      estado: 'ATIVA' as const,
    };
  }

  async atribuirTecnico(dados: {
    osId: string;
    tecnicoUsuarioId: string;
    atribuidoPor: string;
    atribuidoEm: Date;
  }) {
    const os = await this.tx.ordemServico.update({
      where: {
        id: dados.osId,
        empresaId: this.empresaId,
        filialId: this.filialId,
      },
      data: {
        tecnicoUsuarioId: dados.tecnicoUsuarioId,
        tecnicoAtribuidoPor: dados.atribuidoPor,
        tecnicoAtribuidoEm: dados.atribuidoEm,
      },
      include: ORDEM_SERVICO_INCLUDE,
    });
    return mapearOrdemServico(os);
  }

  async registrarCustodiaEvento(dados: {
    numeroVersao: number | null;
    terceirizacaoId: string | null;
    osId: string;
    tipo: OsCustodiaEventoTipo;
    responsavelUsuarioId: string;
    observacao: string | null;
    ocorridoEm: Date;
  }) {
    const evento = await this.tx.ordemServicoCustodiaTerceiroEvento.create({
      data: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        osId: dados.osId,
        tipo: dados.tipo,
        responsavelUsuarioId: dados.responsavelUsuarioId,
        observacao: dados.observacao,
        numeroVersao: dados.numeroVersao,
        terceirizacaoId: dados.terceirizacaoId,
        ocorridoEm: dados.ocorridoEm,
      },
      select: { id: true, tipo: true, observacao: true, ocorridoEm: true },
    });
    return evento;
  }

  async listarPagamentos(osId: string) {
    const rows = await this.tx.caixaMovimento.findMany({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        osId,
        tipo: 'PAGAMENTO_OS',
      },
      orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      empresaId: row.empresaId,
      filialId: row.filialId,
      caixaId: row.caixaId,
      osId: row.osId,
      tipo: row.tipo,
      meio: row.meio,
      valor: row.valor.toFixed(2),
      motivo: row.motivo,
      atorUsuarioId: row.atorUsuarioId,
      ocorridoEm: row.ocorridoEm,
    }));
  }

  async totalPago(osId: string): Promise<string> {
    const result = await this.tx.caixaMovimento.aggregate({
      where: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        osId,
        tipo: 'PAGAMENTO_OS',
      },
      _sum: { valor: true },
    });
    return result._sum.valor?.toFixed(2) ?? '0.00';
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

  async buscarPropostaVigente(osId: string) {
    const proposta = await this.tx.ordemServicoProposta.findFirst({
      where: { empresaId: this.empresaId, filialId: this.filialId, osId },
      orderBy: { numeroVersao: 'desc' },
      include: PROPOSTA_INCLUDE,
    });
    return proposta ? mapearProposta(proposta) : null;
  }

  async substituirProposta(propostaId: string) {
    const atualizada = await this.tx.ordemServicoProposta.updateMany({
      where: { id: propostaId, empresaId: this.empresaId, filialId: this.filialId,
        situacao: { in: ['AGUARDANDO_DECISAO', 'AUTORIZADA'] } },
      data: { situacao: 'SUBSTITUIDA' },
    });
    if (atualizada.count !== 1)
      throw new ApplicationError('CONFLICT', 'A versão vigente não pode ser substituída.');
  }

  async linksRevogadosNaPublicacao(osId: string, numeroVersao: number) {
    const rows = await this.tx.$queryRaw<Array<{ links: string[] }>>`
      SELECT public.korus_os_links_revogados_publicacao(${osId}::UUID,
        ${numeroVersao}::INTEGER) AS links`;
    return rows[0]?.links ?? [];
  }

  async criarProposta(dados: DadosCriacaoProposta) {
    try {
      const rascunho = await this.tx.ordemServicoProposta.create({
        data: {
          empresaId: this.empresaId,
          filialId: this.filialId,
          osId: dados.osId,
          numeroVersao: dados.numeroVersao,
          situacao: 'RASCUNHO',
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
          terceirizacoes: dados.terceirizacoes,
          chaveIdempotencia: dados.chaveIdempotencia,
          hashConteudo: dados.hashConteudo,
          publicadaPor: this.usuarioId,
          itens: {
            createMany: {
              data: dados.itens.map((item, indice) => ({
                sequencia: indice + 1,
                descricao: item.descricao,
                quantidade: item.quantidade,
                valorUnitario: new Prisma.Decimal(item.valorUnitario),
              })),
            },
          },
        },
      });
      const criada = await this.tx.ordemServicoProposta.update({
        where: { id: rascunho.id },
        data: { situacao: dados.situacao },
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

  async decidirPresencial(dados: {
    osId: string; numeroVersao: number; tipo: 'AUTORIZADA' | 'RECUSADA';
    chaveIdempotencia: string; clienteIdentificacao: string;
    referenciaManifestacao: string;
  }): Promise<ResultadoDecisao> {
    const rows = await this.tx.$queryRaw<Array<{ resultado: unknown }>>`
      SELECT public.korus_os_decidir_presencial(${dados.osId}::UUID,
        ${dados.numeroVersao}::INTEGER, ${dados.tipo}::TEXT,
        ${dados.chaveIdempotencia}::UUID, ${dados.clienteIdentificacao}::TEXT,
        ${dados.referenciaManifestacao}::TEXT) AS resultado`;
    return resultadoSql<ResultadoDecisao>(rows[0]?.resultado);
  }

  async emitirLink(dados: {
    osId: string; propostaId: string; chaveIdempotencia: string; tokenHash: string;
  }): Promise<ResultadoLinkEmitido> {
    const rows = await this.tx.$queryRaw<Array<{ resultado: unknown }>>`
      SELECT public.korus_os_emitir_link(${dados.osId}::UUID,
        ${dados.propostaId}::UUID, ${dados.chaveIdempotencia}::UUID,
        ${dados.tokenHash}::CHAR(64)) AS resultado`;
    return resultadoSql<ResultadoLinkEmitido>(rows[0]?.resultado);
  }

  async revogarLink(dados: { osId: string; linkId: string; chaveIdempotencia: string }) {
    const rows = await this.tx.$queryRaw<Array<{ resultado: unknown }>>`
      SELECT public.korus_os_revogar_link(${dados.osId}::UUID,
        ${dados.linkId}::UUID, ${dados.chaveIdempotencia}::UUID) AS resultado`;
    return resultadoSql<{ linkId: string; repetido: boolean }>(rows[0]?.resultado);
  }
}

@Injectable()
export class PrismaOrdensServicoRepository extends OrdensServicoRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
    private readonly globalTransactions: GlobalTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }

  listar(context: TenantAuthorizationContext, filtros: FiltrosOrdensServico) {
    const filiais =
      context.scope === 'FILIAL'
        ? [context.filialId]
        : filtros.filialId
          ? [filtros.filialId]
          : [...context.activeFilialIds];
    return this.transactions.read(
      context,
      prismaTransactionOperation(async (tx) => {
        const trecho = filtros.busca?.replace(/[\\%_]/g, '\\$&');
        const where: Prisma.OrdemServicoWhereInput = {
          empresaId: context.empresaId,
          filialId: { in: filiais },
          ...(filtros.situacao ? { situacao: filtros.situacao } : {}),
          ...(filtros.cpf ? { cpf: filtros.cpf } : {}),
          ...(trecho
            ? {
                OR: [
                  { nome: { contains: trecho, mode: 'insensitive' } },
                  { marca: { contains: trecho, mode: 'insensitive' } },
                  { modelo: { contains: trecho, mode: 'insensitive' } },
                ],
              }
            : {}),
        };
        const total = await tx.ordemServico.count({ where });
        const itens = await tx.ordemServico.findMany({
          where,
          select: RESUMO_SELECT,
          orderBy: [{ criadaEm: 'desc' }, { id: 'desc' }],
          skip: (filtros.pagina - 1) * filtros.limite,
          take: filtros.limite,
        });
        return {
          itens: itens.map(mapearResumo),
          total,
          pagina: filtros.pagina,
          limite: filtros.limite,
        };
      }),
      { sqlReadOnly: true, consistentSnapshot: true },
    );
  }

  consultarPorId(context: TenantAuthorizationContext, osId: string) {
    const filiais =
      context.scope === 'FILIAL'
        ? [context.filialId]
        : [...context.activeFilialIds];
    return this.transactions.read(
      context,
      prismaTransactionOperation(async (tx) => {
        const os = await tx.ordemServico.findFirst({
          where: {
            id: osId,
            empresaId: context.empresaId,
            filialId: { in: filiais },
          },
          select: DETALHE_SELECT,
        });
        return os ? mapearDetalhe(os) : null;
      }),
      { sqlReadOnly: true, consistentSnapshot: true },
    );
  }

  consultarLink(tokenHash: string): Promise<ConsultaLink | null> {
    return this.globalTransactions.execute(prismaTransactionOperation(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ resultado: ConsultaLink | null }>>`
        SELECT public.korus_os_consultar_link(${tokenHash}::CHAR(64)) AS resultado`;
      return rows[0]?.resultado ?? null;
    }));
  }

  decidirLink(dados: {
    tokenHash: string; numeroVersao: number; tipo: 'AUTORIZADA' | 'RECUSADA';
    chaveIdempotencia: string;
  }): Promise<ResultadoDecisao> {
    return this.globalTransactions.execute(prismaTransactionOperation(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ resultado: unknown }>>`
        SELECT public.korus_os_decidir_link(${dados.tokenHash}::CHAR(64),
          ${dados.numeroVersao}::INTEGER, ${dados.tipo}::TEXT,
          ${dados.chaveIdempotencia}::UUID) AS resultado`;
      return resultadoSql<ResultadoDecisao>(rows[0]?.resultado);
    }));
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
