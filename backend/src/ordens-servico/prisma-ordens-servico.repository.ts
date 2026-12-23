import type { TerceirizacaoProposta } from './proposta.js';
import { PrismaCaixaTransaction } from '../caixa/prisma-caixa.repository.js';
import { PrismaEstoqueTransaction } from '../estoque/prisma-estoque.repository.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { minimizeAuditText } from '../audit/audit-text.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import type { OrdemServicoSituacao, OsCustodiaEventoTipo } from './estados.js';
import {
  OrdensServicoRepository,
  type DadosCriacaoOrdemServico,
  type DadosCriacaoProposta,
  type DadosUsoPeca,
  type DadosEstornoPeca,
  type DadosConferenciaPeca,
  type EstornoPecaPersistido,
  type ConferenciaPecaPersistida,
  type FiltrosOrdensServico,
  type OrdemServicoDetalhePublico,
  type OrdemServicoPersistida,
  type OrdemServicoResumoPublico,
  type OrdemServicoTransaction,
  type PropostaPersistida,
  type ConsultaLink,
  type ResultadoDecisao,
  type ResultadoLinkEmitido,
  type UsoPecaPersistido,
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

import { vigenciaDaGarantia, type DecisaoGarantia, type VigenciaGarantia } from './garantia.js';
import { eventoPublico, type EstadoFinanceiro, type EventoFinanceiro } from './financeiro.js';

const GARANTIA_SELECT = {
  garantiaPrazoDias: true,
  osOrigemGarantiaId: true,
  osRaizGarantiaId: true,
  garantiaEntregante: true,
  garantiaTitularidadeDivergente: true,
  garantiaVigenciaNaEntrada: true,
  garantiaDecisao: true,
} satisfies Prisma.OrdemServicoSelect;

const DETALHE_SELECT = {
  ...GARANTIA_SELECT,
  eventosFinanceiros: { orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }] },
  retornosGarantia: {
    orderBy: [{ criadaEm: 'asc' }, { id: 'asc' }],
    select: { id: true, criadaEm: true },
  },
  id: true,
  empresaId: true,
  filialId: true,
  situacao: true,
  motivoEncerramento: true,
  tecnicoUsuarioId: true,
  conclusaoChave: true,
  conclusaoNumeroVersao: true,
  conclusaoEm: true,
  conclusaoPor: true,
  resultadoTecnico: true,
  condicaoFinal: true,
  garantiaPropostaId: true,
  garantiaTermos: true,
  retiradaChave: true,
  retiradaEm: true,
  retiradaPor: true,
  recebedorIdentificacao: true,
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
    select: {
      id: true, tipo: true, observacao: true, ocorridoEm: true,
      responsavelUsuarioId: true,
    },
  },
  custodiaTerceiroEventos: {
    orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
    select: {
      id: true, tipo: true, observacao: true, ocorridoEm: true,
      responsavelUsuarioId: true,
    },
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
    conclusao:
      os.conclusaoEm &&
      os.conclusaoNumeroVersao &&
      os.resultadoTecnico &&
      os.condicaoFinal &&
      os.conclusaoPor
        ? {
            numeroVersao: os.conclusaoNumeroVersao,
            resultadoTecnico: os.resultadoTecnico,
            condicaoFinal: os.condicaoFinal,
            concluidaEm: os.conclusaoEm,
            concluidaPor: os.conclusaoPor,
          }
        : null,
    garantia: os.garantiaPropostaId
      ? {
          propostaId: os.garantiaPropostaId,
          termos: os.garantiaTermos,
          inicioEm: os.retiradaEm,
          ...prazoDaGarantia(os),
        }
      : null,
    ...retornoDaGarantia(os),
    ...(os.retornosGarantia.length ? { retornosGarantia: os.retornosGarantia } : {}),
    ...(os.eventosFinanceiros.length ? { eventosFinanceiros: os.eventosFinanceiros.map(mapearEventoFinanceiro).map(eventoPublico) } : {}),
    retirada:
      os.retiradaEm && os.retiradaPor && os.recebedorIdentificacao
        ? {
            recebedorIdentificacao: os.recebedorIdentificacao,
            entregueEm: os.retiradaEm,
            entreguePor: os.retiradaPor,
          }
        : null,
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
    ).map((evento) => ({
      ...evento,
      observacao:
        evento.observacao === null ? null : minimizeAuditText(evento.observacao),
    })),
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
    responsavelUsuarioId: string;
    observacao: string | null;
    ocorridoEm: Date;
  }[],
  eventosTerceirizados: {
    id: string;
    tipo: OrdemServicoPersistida['custodia'][number]['tipo'];
    responsavelUsuarioId: string;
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
    .map(({ tipo, observacao, ocorridoEm, responsavelUsuarioId }) => ({
      tipo,
      responsavelUsuarioId,
      observacao,
      ocorridoEm,
    }));
}

function mapearEventoFinanceiro(row: Prisma.OrdemServicoEventoFinanceiroGetPayload<object>): EventoFinanceiro {
  return {
    id: row.id, osId: row.osId, atorUsuarioId: row.atorUsuarioId, ocorridoEm: row.ocorridoEm,
    chaveIdempotencia: row.chaveIdempotencia, tipo: row.tipo as EventoFinanceiro['tipo'],
    valor: row.valor?.toFixed(2) ?? null, pagamentoId: row.pagamentoId, movimentoId: row.movimentoId,
    dados: row.dados as EventoFinanceiro['dados'],
  };
}

function prazoDaGarantia(os: Pick<DetalheRow, 'garantiaPrazoDias' | 'retiradaEm'>) {
  return os.garantiaPrazoDias === null ? {} : {
    prazoDias: os.garantiaPrazoDias,
    ...(os.retiradaEm ? { vigencia: vigenciaDaGarantia(os.retiradaEm, os.garantiaPrazoDias, new Date()) } : {}),
  };
}

function retornoDaGarantia(os: Pick<DetalheRow, keyof typeof GARANTIA_SELECT>): Pick<OrdemServicoPersistida, 'retornoGarantia'> {
  if (!os.osOrigemGarantiaId || !os.osRaizGarantiaId || !os.garantiaEntregante) return {};
  const decisao = os.garantiaDecisao as DecisaoGarantia | null;
  const { chaveIdempotencia: _chave, ...decisaoPublica } = decisao ?? {};
  return { retornoGarantia: {
    origemId: os.osOrigemGarantiaId,
    raizId: os.osRaizGarantiaId,
    entregante: os.garantiaEntregante,
    titularidadeDivergente: os.garantiaTitularidadeDivergente === true,
    vigencia: os.garantiaVigenciaNaEntrada as VigenciaGarantia,
    decisao: decisao ? decisaoPublica as NonNullable<OrdemServicoPersistida['retornoGarantia']>['decisao'] : null,
  } };
}

function mapearOrdemServico(os: OrdemServicoRow): OrdemServicoPersistida {
  return {
    id: os.id,
    empresaId: os.empresaId,
    filialId: os.filialId,
    situacao: os.situacao,
    motivoEncerramento: os.motivoEncerramento,
    conclusao:
      os.conclusaoEm &&
      os.conclusaoNumeroVersao &&
      os.resultadoTecnico &&
      os.condicaoFinal &&
      os.conclusaoPor
        ? {
            numeroVersao: os.conclusaoNumeroVersao,
            resultadoTecnico: os.resultadoTecnico,
            condicaoFinal: os.condicaoFinal,
            concluidaEm: os.conclusaoEm,
            concluidaPor: os.conclusaoPor,
          }
        : null,
    conclusaoChave: os.conclusaoChave,
    garantia: os.garantiaPropostaId
      ? {
          propostaId: os.garantiaPropostaId,
          termos: os.garantiaTermos,
          inicioEm: os.retiradaEm,
          ...prazoDaGarantia(os),
        }
      : null,
    ...retornoDaGarantia(os),
    ...(os.garantiaDecisao ? { decisaoGarantia: os.garantiaDecisao as DecisaoGarantia } : {}),
    retirada:
      os.retiradaEm && os.retiradaPor && os.recebedorIdentificacao
        ? {
            recebedorIdentificacao: os.recebedorIdentificacao,
            entregueEm: os.retiradaEm,
            entreguePor: os.retiradaPor,
          }
        : null,
    retiradaChave: os.retiradaChave,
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

type UsoPecaRow = {
  id: string;
  empresaId: string;
  filialId: string;
  osId: string;
  propostaId: string;
  numeroVersao: number;
  produtoId: string;
  localId: string;
  quantidade: number;
  unidadesIds: string[];
  movimentoEstoqueId: string;
  chaveIdempotencia: string;
  hashConteudo: string;
  atorUsuarioId: string;
  ocorridoEm: Date;
};

function mapearUsoPeca(uso: UsoPecaRow): UsoPecaPersistido {
  return {
    id: uso.id,
    empresaId: uso.empresaId,
    filialId: uso.filialId,
    osId: uso.osId,
    propostaId: uso.propostaId,
    numeroVersao: uso.numeroVersao,
    produtoId: uso.produtoId,
    localId: uso.localId,
    quantidade: uso.quantidade,
    unidadesIds: uso.unidadesIds,
    movimentoEstoqueId: uso.movimentoEstoqueId,
    chaveIdempotencia: uso.chaveIdempotencia,
    hashConteudo: uso.hashConteudo,
    atorUsuarioId: uso.atorUsuarioId,
    ocorridoEm: uso.ocorridoEm,
  };
}

type EstornoRow = {
  id: string; osId: string; usoId: string; movimentoSaidaId: string;
  quantidade: number; unidadesIds: string[]; motivo: string;
  chaveIdempotencia: string; hashConteudo: string; atorUsuarioId: string;
  ocorridoEm: Date;
};

function mapearEstorno(row: EstornoRow): EstornoPecaPersistido {
  return {
    id: row.id, osId: row.osId, usoId: row.usoId,
    movimentoSaidaId: row.movimentoSaidaId, quantidade: row.quantidade,
    unidadesIds: row.unidadesIds, motivo: row.motivo,
    chaveIdempotencia: row.chaveIdempotencia, hashConteudo: row.hashConteudo,
    atorUsuarioId: row.atorUsuarioId, ocorridoEm: row.ocorridoEm,
  };
}

type ConferenciaRow = {
  id: string; osId: string; usoId: string; estornoId: string;
  condicao: string; quantidade: number; unidadesIds: string[];
  localId: string | null; movimentoEntradaId: string | null;
  observacao: string | null; chaveIdempotencia: string; hashConteudo: string;
  atorUsuarioId: string; ocorridoEm: Date;
};

function mapearConferencia(row: ConferenciaRow): ConferenciaPecaPersistida {
  return {
    id: row.id, osId: row.osId, usoId: row.usoId, estornoId: row.estornoId,
    condicao: row.condicao === 'APTA' ? 'APTA' : 'INAPTA',
    quantidade: row.quantidade, unidadesIds: row.unidadesIds,
    localId: row.localId, movimentoEntradaId: row.movimentoEntradaId,
    observacao: row.observacao, chaveIdempotencia: row.chaveIdempotencia,
    hashConteudo: row.hashConteudo, atorUsuarioId: row.atorUsuarioId,
    ocorridoEm: row.ocorridoEm,
  };
}

function chaveIdempotenciaDuplicada(error: unknown): boolean {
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
      driver.cause.constraint?.index === 'chaves_os_pkey' ||
      driver.cause.constraint?.index?.startsWith('os_pecas_') === true ||
      driver.cause.constraint?.index?.startsWith(
        'ordens_servico_empresa_id_chave_idempotencia_key',
      ) === true ||
      driver.cause.constraint?.index?.startsWith(
        'ordens_servico_propostas_empresa_id_chave_idempotencia_key',
      ) === true)
  );
}

/** Apenas infraestrutura: compor com o mesmo cliente/contexto da transação externa. */
export class PrismaOrdemServicoTransaction implements OrdemServicoTransaction {
  readonly auditoria;
  readonly caixa;
  readonly estoque;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
    private readonly usuarioId: string,
    audit: PrismaAuditRepositoryFactory,
  ) {
    this.auditoria = audit.forTransaction(tx);
    this.caixa = new PrismaCaixaTransaction(tx, empresaId, filialId, usuarioId, audit);
    this.estoque = new PrismaEstoqueTransaction(
      tx,
      empresaId,
      filialId,
      usuarioId,
      audit,
    );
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
          ...(dados.retornoGarantia ? {
            osOrigemGarantiaId: dados.retornoGarantia.origemId,
            osRaizGarantiaId: dados.retornoGarantia.raizId,
            garantiaEntregante: dados.retornoGarantia.entregante,
            garantiaTitularidadeDivergente: dados.retornoGarantia.titularidadeDivergente,
            garantiaVigenciaNaEntrada: dados.retornoGarantia.vigencia,
          } : {}),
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

  async decidirGarantia(osId: string, decisao: DecisaoGarantia) {
    try {
      await this.tx.ordemServico.update({ where: { id: osId }, data: { garantiaDecisao: decisao } });
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError('CONFLICT', 'Chave de idempotência já utilizada.');
      throw error;
    }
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

  async estadoFinanceiro(osId: string): Promise<EstadoFinanceiro> {
    const [resumo] = await this.tx.$queryRaw<EstadoFinanceiro[]>`
      SELECT proposta_id AS "propostaId", numero_versao AS "numeroVersao", round(valor_devido,2)::TEXT AS "valorDevido",
        round(recebido_liquido,2)::TEXT AS "recebidoLiquido", round(valor_servico,2)::TEXT AS "valorServico",
        round(taxa_devida,2)::TEXT AS "taxaDevida", round(limite_servico_recusa,2)::TEXT AS "limiteServicoRecusa",
        pendente_discriminacao AS "pendenteDiscriminacao"
      FROM public.korus_os_estado_financeiro(${osId}::UUID)
    `;
    if (!resumo) throw new ApplicationError('NOT_FOUND', 'Ordem de serviço não encontrada.');
    return resumo;
  }

  async taxaDiagnosticoAtiva(osId: string) {
    const [row] = await this.tx.$queryRaw<{ valor: string | null }[]>`
      SELECT public.korus_os_taxa_no_instante(${osId}::UUID, 'infinity'::TIMESTAMPTZ)::TEXT AS valor
    `;
    return row.valor;
  }

  async eventoFinanceiroPorChave(chaveIdempotencia: string) {
    const row = await this.tx.ordemServicoEventoFinanceiro.findUnique({ where: {
      empresaId_chaveIdempotencia: { empresaId: this.empresaId, chaveIdempotencia },
    } });
    return row ? mapearEventoFinanceiro(row) : null;
  }

  async registrarEventoFinanceiro(evento: Omit<EventoFinanceiro, 'ocorridoEm' | 'atorUsuarioId'>) {
    const row = await this.tx.ordemServicoEventoFinanceiro.create({ data: {
      ...evento, empresaId: this.empresaId, filialId: this.filialId, atorUsuarioId: this.usuarioId,
    } });
    return mapearEventoFinanceiro(row);
  }

  async compensadoPorPagamento(pagamentoId: string) {
    const result = await this.tx.ordemServicoEventoFinanceiro.aggregate({ where: {
      empresaId: this.empresaId, filialId: this.filialId, pagamentoId,
    }, _sum: { valor: true } });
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

  async concluir(dados: {
    osId: string;
    chaveIdempotencia: string;
    numeroVersao: number;
    resultadoTecnico: string;
    condicaoFinal: string;
    propostaId: string;
    termosGarantia: string | null;
    garantiaPrazoDias: number | null;
    concluidaEm: Date;
  }) {
    let linhas;
    try {
      linhas = await this.tx.ordemServico.updateMany({
        where: {
          id: dados.osId,
          empresaId: this.empresaId,
          filialId: this.filialId,
          situacao: 'EM_EXECUCAO',
          conclusaoChave: null,
        },
        data: {
          situacao: 'PRONTA_PARA_RETIRADA',
          conclusaoChave: dados.chaveIdempotencia,
          conclusaoNumeroVersao: dados.numeroVersao,
          conclusaoEm: dados.concluidaEm,
          conclusaoPor: this.usuarioId,
          resultadoTecnico: dados.resultadoTecnico,
          condicaoFinal: dados.condicaoFinal,
          garantiaPropostaId: dados.propostaId,
          garantiaTermos: dados.termosGarantia,
          garantiaPrazoDias: dados.garantiaPrazoDias,
        },
      });
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência já utilizada.',
        );
      throw error;
    }
    if (linhas.count !== 1)
      throw new ApplicationError(
        'CONFLICT',
        'A OS não permite conclusão técnica.',
      );
  }

  async listarPecasAplicadas(osId: string) {
    const usos = await this.tx.ordemServicoPecaUtilizada.findMany({
      where: { osId, empresaId: this.empresaId, filialId: this.filialId },
      orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        produtoId: true,
        numeroVersao: true,
        quantidade: true,
        estornos: { select: { quantidade: true } },
      },
    });
    return usos.flatMap((uso) => {
      const quantidadeAplicada = uso.quantidade - uso.estornos.reduce(
        (total, estorno) => total + estorno.quantidade,
        0,
      );
      return quantidadeAplicada > 0
        ? [{ usoId: uso.id, produtoId: uso.produtoId,
            numeroVersao: uso.numeroVersao, quantidadeAplicada }]
        : [];
    });
  }

  async retirar(dados: {
    osId: string;
    situacaoAtual: 'PRONTA_PARA_RETIRADA' | 'RECUSADA_AGUARDANDO_RETIRADA';
    chaveIdempotencia: string;
    recebedorIdentificacao: string;
    motivo: 'REPARO_REALIZADO' | 'ORCAMENTO_RECUSADO';
    entregueEm: Date;
  }) {
    const evento = await this.tx.ordemServicoCustodiaEvento.create({
      data: {
        empresaId: this.empresaId,
        filialId: this.filialId,
        osId: dados.osId,
        tipo: 'ENTREGA_CLIENTE',
        responsavelUsuarioId: this.usuarioId,
        ocorridoEm: dados.entregueEm,
      },
    });
    let linhas;
    try {
      linhas = await this.tx.ordemServico.updateMany({
        where: {
          id: dados.osId,
          empresaId: this.empresaId,
          filialId: this.filialId,
          situacao: dados.situacaoAtual,
          retiradaChave: null,
        },
        data: {
          situacao: 'ENCERRADA',
          motivoEncerramento: dados.motivo,
          retiradaChave: dados.chaveIdempotencia,
          retiradaEm: dados.entregueEm,
          retiradaPor: this.usuarioId,
          recebedorIdentificacao: dados.recebedorIdentificacao,
        },
      });
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência já utilizada.',
        );
      throw error;
    }
    if (linhas.count !== 1)
      throw new ApplicationError('CONFLICT', 'A OS não permite retirada.');
    return { id: evento.id };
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

  async buscarUsoPecaPorChave(chave: string) {
    const uso = await this.tx.ordemServicoPecaUtilizada.findUnique({
      where: {
        empresaId_chaveIdempotencia: {
          empresaId: this.empresaId,
          chaveIdempotencia: chave,
        },
      },
    });
    return uso ? mapearUsoPeca(uso) : null;
  }

  async registrarUsoPeca(dados: DadosUsoPeca) {
    try {
      const uso = await this.tx.ordemServicoPecaUtilizada.create({
        data: {
          empresaId: this.empresaId,
          filialId: this.filialId,
          osId: dados.osId,
          propostaId: dados.propostaId,
          numeroVersao: dados.numeroVersao,
          produtoId: dados.produtoId,
          localId: dados.localId,
          quantidade: dados.quantidade,
          unidadesIds: dados.unidadesIds ?? [],
          movimentoEstoqueId: dados.movimentoEstoqueId,
          chaveIdempotencia: dados.chaveIdempotencia,
          hashConteudo: dados.hashConteudo,
          atorUsuarioId: this.usuarioId,
          ocorridoEm: dados.ocorridoEm,
        },
      });
      return mapearUsoPeca(uso);
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência já utilizada.',
        );
      throw error;
    }
  }

  async buscarUsoPecaPorId(id: string) {
    const row = await this.tx.ordemServicoPecaUtilizada.findFirst({
      where: { id, empresaId: this.empresaId, filialId: this.filialId },
    });
    return row ? mapearUsoPeca(row) : null;
  }

  async bloquearCorrecao(tipo: 'uso' | 'estorno', id: string) {
    await this.tx.$queryRaw`
      SELECT 1 FROM (SELECT pg_advisory_xact_lock(
        hashtext(${this.empresaId}), hashtext(${tipo + ':' + id})
      )) AS lock`;
  }

  async buscarEstornoPorChave(chave: string) {
    const row = await this.tx.ordemServicoPecaEstorno.findUnique({
      where: { empresaId_chaveIdempotencia: { empresaId: this.empresaId, chaveIdempotencia: chave } },
    });
    return row ? mapearEstorno(row) : null;
  }

  async buscarConferenciaPorChave(chave: string) {
    const row = await this.tx.ordemServicoPecaConferencia.findUnique({
      where: { empresaId_chaveIdempotencia: { empresaId: this.empresaId, chaveIdempotencia: chave } },
    });
    return row ? mapearConferencia(row) : null;
  }

  async buscarEstornoPorId(id: string) {
    const row = await this.tx.ordemServicoPecaEstorno.findFirst({
      where: { id, empresaId: this.empresaId, filialId: this.filialId },
    });
    return row ? mapearEstorno(row) : null;
  }

  async listarEstornosDoUso(usoId: string) {
    const rows = await this.tx.ordemServicoPecaEstorno.findMany({
      where: { usoId, empresaId: this.empresaId, filialId: this.filialId },
      orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mapearEstorno);
  }

  async listarConferenciasDoEstorno(estornoId: string) {
    const rows = await this.tx.ordemServicoPecaConferencia.findMany({
      where: { estornoId, empresaId: this.empresaId, filialId: this.filialId },
      orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mapearConferencia);
  }

  async registrarEstornoPeca(dados: DadosEstornoPeca) {
    try {
      const row = await this.tx.ordemServicoPecaEstorno.create({ data: {
        empresaId: this.empresaId, filialId: this.filialId,
        osId: dados.osId, usoId: dados.usoId,
        movimentoSaidaId: dados.movimentoSaidaId,
        quantidade: dados.quantidade, unidadesIds: dados.unidadesIds ?? [],
        motivo: dados.motivo, chaveIdempotencia: dados.chaveIdempotencia,
        hashConteudo: dados.hashConteudo, atorUsuarioId: this.usuarioId,
      } });
      return mapearEstorno(row);
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError('CONFLICT', 'Chave de idempotência já utilizada.');
      throw error;
    }
  }

  async registrarConferenciaPeca(dados: DadosConferenciaPeca) {
    try {
      const row = await this.tx.ordemServicoPecaConferencia.create({ data: {
        empresaId: this.empresaId, filialId: this.filialId,
        osId: dados.osId, usoId: dados.usoId, estornoId: dados.estornoId,
        condicao: dados.condicao, quantidade: dados.quantidade,
        unidadesIds: dados.unidadesIds ?? [], localId: dados.localId ?? null,
        movimentoEntradaId: dados.movimentoEntradaId,
        observacao: dados.observacao ?? null,
        chaveIdempotencia: dados.chaveIdempotencia,
        hashConteudo: dados.hashConteudo, atorUsuarioId: this.usuarioId,
        ...(dados.ocorridoEm ? { ocorridoEm: dados.ocorridoEm } : {}),
      } });
      return mapearConferencia(row);
    } catch (error) {
      if (chaveIdempotenciaDuplicada(error))
        throw new ApplicationError('CONFLICT', 'Chave de idempotência já utilizada.');
      throw error;
    }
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

  listarPecas(
    context: TenantAuthorizationContext,
    osId: string,
    pagina: number,
    limite: number,
    limiteHistorico = 20,
  ) {
    if (context.scope !== 'FILIAL')
      throw new ApplicationError('AUTHORIZATION', 'Filial obrigatória.');
    return this.transactions.read(
      context,
      prismaTransactionOperation(async (tx, modulos) => {
        await modulos.exigirCapacidade('ORDENS_SERVICO');
        const where = {
          empresaId: context.empresaId,
          filialId: context.filialId,
          osId,
        };
        const os = await tx.ordemServico.findFirst({
          where: {
            id: osId,
            empresaId: context.empresaId,
            filialId: context.filialId,
          },
          select: { id: true },
        });
        if (!os)
          throw new ApplicationError(
            'NOT_FOUND',
            'Ordem de serviço não encontrada.',
          );
        const [agregadoUsos, agregadoEstornosOs, conferenciasOs, usos] =
          await Promise.all([
            tx.ordemServicoPecaUtilizada.aggregate({
              where,
              _count: { _all: true },
              _sum: { quantidade: true },
            }),
            tx.ordemServicoPecaEstorno.aggregate({
              where,
              _sum: { quantidade: true },
            }),
            tx.ordemServicoPecaConferencia.groupBy({
              by: ['condicao'],
              where,
              _sum: { quantidade: true },
            }),
            tx.ordemServicoPecaUtilizada.findMany({
              where,
              orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
              skip: (pagina - 1) * limite,
              take: limite,
              include: {
                produto: { select: { id: true, nome: true } },
                local: {
                  select: { id: true, codigo: true, descricao: true },
                },
                estornos: {
                  orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
                  take: limiteHistorico,
                  include: {
                    conferencias: {
                      orderBy: [{ ocorridoEm: 'asc' }, { id: 'asc' }],
                      take: limiteHistorico,
                    },
                  },
                },
              },
            }),
          ]);
        const usoIds = usos.map((u) => u.id);
        const estornoIds = usos.flatMap((u) => u.estornos.map((e) => e.id));
        const [estornosPorUso, conferenciasPorUso, conferenciasPorEstorno] =
          usoIds.length === 0
            ? [[], [], []]
            : await Promise.all([
                tx.ordemServicoPecaEstorno.groupBy({
                  by: ['usoId'],
                  where: { ...where, usoId: { in: usoIds } },
                  _count: { _all: true },
                  _sum: { quantidade: true },
                }),
                tx.ordemServicoPecaConferencia.groupBy({
                  by: ['usoId', 'condicao'],
                  where: { ...where, usoId: { in: usoIds } },
                  _sum: { quantidade: true },
                }),
                estornoIds.length === 0
                  ? Promise.resolve([])
                  : tx.ordemServicoPecaConferencia.groupBy({
                      by: ['estornoId', 'condicao'],
                      where: { ...where, estornoId: { in: estornoIds } },
                      _count: { _all: true },
                      _sum: { quantidade: true },
                    }),
              ]);
        const mapaEstornosUso = new Map(
          estornosPorUso.map((item) => [
            item.usoId,
            {
              total: item._count._all,
              quantidade: item._sum.quantidade ?? 0,
            },
          ]),
        );
        const mapaConfUso = new Map<
          string,
          { apta: number; inapta: number }
        >();
        for (const item of conferenciasPorUso) {
          const atual = mapaConfUso.get(item.usoId) ?? { apta: 0, inapta: 0 };
          const qtd = item._sum.quantidade ?? 0;
          if (item.condicao === 'APTA') atual.apta += qtd;
          else atual.inapta += qtd;
          mapaConfUso.set(item.usoId, atual);
        }
        const mapaConfEstorno = new Map<
          string,
          { total: number; apta: number; inapta: number }
        >();
        for (const item of conferenciasPorEstorno) {
          const atual = mapaConfEstorno.get(item.estornoId) ?? {
            total: 0,
            apta: 0,
            inapta: 0,
          };
          const qtd = item._sum.quantidade ?? 0;
          atual.total += item._count._all;
          if (item.condicao === 'APTA') atual.apta += qtd;
          else atual.inapta += qtd;
          mapaConfEstorno.set(item.estornoId, atual);
        }
        const quantidadeUtilizada = agregadoUsos._sum.quantidade ?? 0;
        const quantidadeEstornada = agregadoEstornosOs._sum.quantidade ?? 0;
        const quantidadeDevolvida = conferenciasOs
          .filter((item) => item.condicao === 'APTA')
          .reduce((sum, item) => sum + (item._sum.quantidade ?? 0), 0);
        const quantidadeInapta = conferenciasOs
          .filter((item) => item.condicao === 'INAPTA')
          .reduce((sum, item) => sum + (item._sum.quantidade ?? 0), 0);
        return {
          total: agregadoUsos._count._all,
          pagina,
          limite,
          limiteHistorico,
          resumo: {
            quantidadeUtilizada,
            quantidadeEstornada,
            quantidadeAplicada: quantidadeUtilizada - quantidadeEstornada,
            quantidadeDevolvida,
            quantidadeInapta,
            quantidadePendente:
              quantidadeEstornada - quantidadeDevolvida - quantidadeInapta,
          },
          itens: usos.map((uso) => {
            const estornos = uso.estornos.map((row) => {
              const conferencias = row.conferencias.map((c) => {
                const {
                  chaveIdempotencia: _chave,
                  hashConteudo: _hash,
                  ...publica
                } = mapearConferencia(c);
                return {
                  ...publica,
                  observacao: publica.observacao === null
                    ? null : minimizeAuditText(publica.observacao),
                };
              });
              const consolidadoEstorno = mapaConfEstorno.get(row.id) ?? {
                total: 0,
                apta: 0,
                inapta: 0,
              };
              const {
                chaveIdempotencia: _chave,
                hashConteudo: _hash,
                ...publico
              } = mapearEstorno(row);
              return {
                ...publico,
                motivo: minimizeAuditText(publico.motivo),
                conferencias,
                totalConferencias: consolidadoEstorno.total,
                quantidadeDevolvida: consolidadoEstorno.apta,
                quantidadeInapta: consolidadoEstorno.inapta,
                quantidadePendente:
                  row.quantidade -
                  consolidadoEstorno.apta -
                  consolidadoEstorno.inapta,
              };
            });
            const consolidadoUsoEstorno = mapaEstornosUso.get(uso.id) ?? {
              total: 0,
              quantidade: 0,
            };
            const consolidadoUsoConf = mapaConfUso.get(uso.id) ?? {
              apta: 0,
              inapta: 0,
            };
            return {
              uso: {
                id: uso.id,
                osId: uso.osId,
                propostaId: uso.propostaId,
                numeroVersao: uso.numeroVersao,
                produtoId: uso.produtoId,
                localId: uso.localId,
                quantidade: uso.quantidade,
                unidadesIds: uso.unidadesIds,
                movimentoEstoqueId: uso.movimentoEstoqueId,
                atorUsuarioId: uso.atorUsuarioId,
                ocorridoEm: uso.ocorridoEm,
              },
              produto: uso.produto,
              local: uso.local,
              totalEstornos: consolidadoUsoEstorno.total,
              quantidadeEstornada: consolidadoUsoEstorno.quantidade,
              quantidadeAplicada:
                uso.quantidade - consolidadoUsoEstorno.quantidade,
              quantidadeDevolvida: consolidadoUsoConf.apta,
              quantidadeInapta: consolidadoUsoConf.inapta,
              quantidadePendente:
                consolidadoUsoEstorno.quantidade -
                consolidadoUsoConf.apta -
                consolidadoUsoConf.inapta,
              estornos,
            };
          }),
        };
      }),
      { sqlReadOnly: true, consistentSnapshot: true },
    );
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
      prismaTransactionOperation(async (tx, modulos) => {
        await modulos.exigirCapacidade('ORDENS_SERVICO');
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
      prismaTransactionOperation(async (tx, modulos) => {
        await modulos.exigirCapacidade('ORDENS_SERVICO');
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
        SELECT public.korus_os_consultar_link_com_marca(${tokenHash}::CHAR(64)) AS resultado`;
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
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('ORDENS_SERVICO');
      return operation(
        new PrismaOrdemServicoTransaction(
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
