import { Injectable } from '@nestjs/common';
import { minimizeAuditText } from '../audit/audit-text.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import {
  situacaoValida,
  validarTransicao,
  type OrdemServicoSituacao,
} from './estados.js';
import { normalizarPagamento, hashPagamento } from './pagamento.js';
import { valorMonetario, formatarCentavos } from '../caixa/caixa.js';
import { EstoqueService } from '../estoque/estoque.service.js';
import { Cpf } from '../common/cpf.js';
import { normalizarConclusao, normalizarRetirada } from './encerramento.js';
import { conferirAparelho, normalizarDecisaoGarantia, vigenciaDaGarantia, type RetornoGarantia } from './garantia.js';
import { centavos, eventoPublico, normalizarEventoFinanceiro, saldos, type ComandoFinanceiro, type EstadoFinanceiro } from './financeiro.js';
import { PublicacaoService, versaoDaMidia } from '../white-label/publicacao.service.js';
import { hashToken, normalizarChave, normalizarDecisao, uuid } from './decisao.js';
import { hashDoComando as hashUsoPeca, normalizarUsoPeca } from './peca.js';
import {
  hashCorrecaoPeca, normalizarConferenciaPeca, normalizarEstornoPeca,
} from './peca-correcao.js';
import {
  OrdensServicoRepository,
  type OrdemServicoPersistida,
  type OrdemServicoPublica,
  type OrdemServicoTransaction,
  type FiltrosOrdensServico,
  type PropostaPersistida,
  type PropostaPublica,
  type ResultadoPublicacaoProposta,
  type ResultadoRecepcao,
  type UsoPecaPersistido,
  type UsoPecaPublico,
  type EstornoPecaPersistido,
  type ConferenciaPecaPersistida,
} from './ordens-servico.repository.js';
import {
  normalizarProposta,
  normalizarPrestador,
  type TerceirizacaoProposta,
  hashDoComando as hashProposta,
} from './proposta.js';
import {
  foraDoHashIgual,
  hashDoComando as hashRecepcao,
  normalizarRecepcao,
  type ComandoRecepcao,
} from './recepcao.js';

function escrita(
  context: TenantAuthorizationContext,
): asserts context is FilialAuthorizationContext {
  if (
    context.scope !== 'FILIAL' ||
    context.access !== 'READ_WRITE' ||
    !['ADMINISTRADOR', 'OPERACIONAL'].includes(context.perfil)
  )
    throw new ApplicationError(
      'AUTHORIZATION',
      'A operação exige acesso de escrita à filial autorizada.',
    );
}

function idValido(id: string, campo: string): void {
  if (typeof id !== 'string' || !isValidUuid(id))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
}

function normalizarAtribuicaoTecnico(input: unknown): { usuarioId: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ApplicationError('VALIDATION', 'Dados de técnico inválidos.');
  const dados = input as Record<string, unknown>;
  if (
    Object.keys(dados).length !== 1 ||
    typeof dados.usuarioId !== 'string' ||
    !isValidUuid(dados.usuarioId)
  )
    throw new ApplicationError('VALIDATION', 'Técnico inválido.');
  return { usuarioId: dados.usuarioId };
}

function normalizarDadosCustodia(input: unknown, saida: boolean): {
  observacao: string; numeroVersao: number | null; terceirizacaoId: string | null;
} {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ApplicationError('VALIDATION', 'Dados de custódia inválidos.');
  const dados = input as Record<string, unknown>;
  if (Object.keys(dados).some((key) => !(saida ? ['observacao', 'numeroVersao', 'terceirizacaoId'] : ['observacao']).includes(key)))
    throw new ApplicationError('VALIDATION', 'Dados de custódia inválidos.');
  if (
    'observacao' in dados &&
    typeof dados.observacao !== 'string'
  )
    throw new ApplicationError('VALIDATION', 'Observação de custódia inválida.');
  const observacao =
    typeof dados.observacao === 'string' ? dados.observacao.trim() || null : null;
  if (!observacao || observacao.length > 500)
    throw new ApplicationError('VALIDATION', 'Observação de custódia inválida.');
  if (saida && (!Number.isSafeInteger(dados.numeroVersao) || (dados.numeroVersao as number) < 1))
    throw new ApplicationError('VALIDATION', 'Número da versão inválido.');
  return {
    observacao,
    numeroVersao: saida ? dados.numeroVersao as number : null,
    terceirizacaoId: saida ? uuid(dados.terceirizacaoId, 'Terceirização') : null,
  };
}

export function comandoDaPersistida(
  os: OrdemServicoPersistida,
): ComandoRecepcao {
  return {
    chaveIdempotencia: os.chaveIdempotencia,
    cliente: {
      cpf: os.cliente.cpf,
      nome: os.cliente.nome,
      telefone: os.cliente.telefone,
    },
    aparelho: {
      marca: os.aparelho.marca,
      modelo: os.aparelho.modelo,
      cor: os.aparelho.cor,
      identificadores: os.aparelho.identificadores,
    },
    defeitoRelatado: os.defeitoRelatado,
    checklist: os.checklist,
    ...(os.retornoGarantia ? {
      osOrigemGarantiaId: os.retornoGarantia.origemId,
      entreganteIdentificacao: os.retornoGarantia.entregante,
      titularidadeDivergente: os.retornoGarantia.titularidadeDivergente,
    } : {}),
  };
}

export function ordemServicoPublica(
  os: OrdemServicoPersistida,
): OrdemServicoPublica {
  const {
    chaveIdempotencia: _chave,
    hashConteudo: _hash,
    atorUsuarioId: _ator,
    conclusaoChave: _conclusaoChave,
    retiradaChave: _retiradaChave,
    decisaoGarantia: _decisaoGarantia,
    ...publica
  } = os;
  return {
    ...publica,
    custodia: publica.custodia.map((evento) => ({
      tipo: evento.tipo,
      responsavelUsuarioId: evento.responsavelUsuarioId,
      ocorridoEm: evento.ocorridoEm,
      observacao:
        evento.observacao === null ? null : minimizeAuditText(evento.observacao),
    })),
  };
}

export function propostaPublica(proposta: PropostaPersistida): PropostaPublica {
  const {
    chaveIdempotencia: _chave,
    hashConteudo: _hash,
    publicadaPor: _ator,
    ordemServicoSituacao: _situacao,
    ...publica
  } = proposta;
  return publica;
}

export function usoPecaPublico(uso: UsoPecaPersistido): UsoPecaPublico {
  const {
    empresaId: _empresa,
    filialId: _filial,
    chaveIdempotencia: _chave,
    hashConteudo: _hash,
    ...publico
  } = uso;
  return publico;
}

function estornoPublico(estorno: EstornoPecaPersistido) {
  const { chaveIdempotencia: _chave, hashConteudo: _hash, ...publico } = estorno;
  return publico;
}

function conferenciaPublica(conferencia: ConferenciaPecaPersistida) {
  const { chaveIdempotencia: _chave, hashConteudo: _hash, ...publico } = conferencia;
  return publico;
}

function validarUnidadesCorrecao(
  selecionadas: string[] | undefined,
  disponiveis: string[],
  utilizadas: string[],
) {
  if (disponiveis.length === 0) {
    if (selecionadas)
      throw new ApplicationError('VALIDATION', 'Produto não aceita seleção de unidades.');
    return;
  }
  if (!selecionadas || selecionadas.some((id) => !disponiveis.includes(id) || utilizadas.includes(id)))
    throw new ApplicationError('CONFLICT', 'Unidades indisponíveis para correção.');
}

/**
 * Conteúdo do recibo lógico evolutivo não fiscal. Cada mutação relevante da
 * OS gera uma nova versão do recibo na mesma transação; o histórico das
 * versões anteriores permanece preservado (RN-180, RNF-107).
 */
export function conteudoDoRecibo(dados: {
  situacao: OrdemServicoSituacao;
  cliente: ComandoRecepcao['cliente'];
  aparelho: ComandoRecepcao['aparelho'];
  defeitoRelatado: string;
  checklist: ComandoRecepcao['checklist'];
  custodiaAbertaEm: Date;
  proposta?: {
    numeroVersao: number;
    tipo: string;
    diagnostico: string;
    taxaDiagnostico: { valor: string; autorizadaPreviamente: boolean } | null;
    itens: { descricao: string; quantidade: number; valorUnitario: string }[];
    valorTotal: string;
    condicoes: string | null;
    condicoesGarantia: string | null;
    terceirizacoes: TerceirizacaoProposta[];
  };
}): Record<string, unknown> {
  return {
    situacao: dados.situacao,
    cliente: { ...dados.cliente },
    aparelho: {
      marca: dados.aparelho.marca,
      modelo: dados.aparelho.modelo,
      cor: dados.aparelho.cor,
      identificadores: dados.aparelho.identificadores,
    },
    defeitoRelatado: dados.defeitoRelatado,
    checklist: dados.checklist,
    custodiaAbertaEm: dados.custodiaAbertaEm.toISOString(),
    ...(dados.proposta ? { proposta: dados.proposta } : {}),
  };
}

@Injectable()
export class OrdensServicoService {
  constructor(
    private readonly ordens: OrdensServicoRepository,
    private readonly estoque: EstoqueService,
    private readonly publicacao: PublicacaoService,
  ) {}

  listar(context: TenantAuthorizationContext, input: unknown) {
    const query = this.query(input, context.scope === 'CONSOLIDATED');
    const filtros: FiltrosOrdensServico = {
      pagina: this.inteiro(query.pagina, 1, 100000),
      limite: this.inteiro(query.limite, 20, 100),
    };
    if (query.situacao !== undefined)
      filtros.situacao = situacaoValida(query.situacao);
    if (query.cpf !== undefined) {
      if (typeof query.cpf !== 'string')
        throw new ApplicationError('VALIDATION', 'CPF inválido.');
      filtros.cpf = Cpf.from(query.cpf).value;
    }
    if (query.busca !== undefined) {
      if (
        typeof query.busca !== 'string' ||
        !query.busca.trim() ||
        query.busca.trim().length > 100
      )
        throw new ApplicationError('VALIDATION', 'Busca inválida.');
      filtros.busca = query.busca.trim();
    }
    if (query.filialId !== undefined) {
      if (typeof query.filialId !== 'string' || !isValidUuid(query.filialId))
        throw new ApplicationError('VALIDATION', 'Filial inválida.');
      if (
        context.scope !== 'CONSOLIDATED' ||
        !context.activeFilialIds.includes(
          query.filialId as (typeof context.activeFilialIds)[number],
        )
      )
        throw new ApplicationError(
          'AUTHORIZATION',
          'Filial fora do escopo autorizado.',
        );
      filtros.filialId = query.filialId;
    }
    return this.ordens.listar(context, filtros);
  }

  async consultar(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    this.query(input, false, true);
    idValido(osId, 'Ordem de serviço');
    const os = await this.ordens.consultarPorId(context, osId);
    if (!os)
      throw new ApplicationError(
        'NOT_FOUND',
        'Ordem de serviço não encontrada.',
      );
    return os;
  }

  private query(
    input: unknown,
    consolidado: boolean,
    detalhe = false,
  ): Record<string, unknown> {
    const campos = detalhe
      ? []
      : consolidado
        ? ['pagina', 'limite', 'situacao', 'cpf', 'busca', 'filialId']
        : ['pagina', 'limite', 'situacao', 'cpf', 'busca'];
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((chave) => !campos.includes(chave))
    )
      throw new ApplicationError(
        'VALIDATION',
        'Parâmetros de consulta inválidos.',
      );
    return input as Record<string, unknown>;
  }

  private inteiro(value: unknown, padrao: number, maximo: number): number {
    if (value === undefined) return padrao;
    if (
      typeof value !== 'string' ||
      !/^[1-9]\d*$/.test(value) ||
      !Number.isSafeInteger(Number(value)) ||
      Number(value) > maximo
    )
      throw new ApplicationError('VALIDATION', 'Paginação inválida.');
    return Number(value);
  }

  receber(context: TenantAuthorizationContext, input: unknown) {
    escrita(context);
    return this.ordens.transaction(context, (tx) =>
      this.receberNaTransacao(tx, context, input),
    );
  }

  /** Reutilizável por integrações posteriores: participante na transação do chamador. */
  async receberNaTransacao(
    tx: OrdemServicoTransaction,
    context: TenantAuthorizationContext,
    input: unknown,
  ): Promise<ResultadoRecepcao> {
    escrita(context);
    const comando = normalizarRecepcao(input);
    const hashConteudo = hashRecepcao(context.filialId, comando);

    await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
    const existente = await tx.buscarOrdemServicoPorChave(
      comando.chaveIdempotencia,
    );
    if (existente) {
      if (
        existente.hashConteudo !== hashConteudo ||
        existente.atorUsuarioId !== context.usuarioId ||
        !foraDoHashIgual(comandoDaPersistida(existente), comando)
      )
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência reutilizada com conteúdo incompatível.',
        );
      return { ordemServico: ordemServicoPublica(existente), repetido: true };
    }

    const recebidaEm = new Date();
    let retornoGarantia: RetornoGarantia | undefined;
    if (comando.osOrigemGarantiaId) {
      const origem = await tx.bloquearOrdemServico(comando.osOrigemGarantiaId);
      if (origem.situacao !== 'ENCERRADA' || origem.motivoEncerramento !== 'REPARO_REALIZADO')
        throw new ApplicationError('CONFLICT', 'O retorno exige uma OS encerrada com reparo.');
      if (origem.cliente.cpf !== comando.cliente.cpf || origem.cliente.nome !== comando.cliente.nome)
        throw new ApplicationError('VALIDATION', 'Use o cliente da OS de origem como referência.');
      if (!conferirAparelho(origem.aparelho, comando.aparelho))
        throw new ApplicationError('CONFLICT', 'O aparelho informado diverge da OS de origem.');
      retornoGarantia = {
        origemId: origem.id,
        raizId: origem.retornoGarantia?.raizId ?? origem.id,
        entregante: comando.entreganteIdentificacao!,
        titularidadeDivergente: comando.titularidadeDivergente === true,
        vigencia: vigenciaDaGarantia(origem.garantia?.inicioEm ?? null, origem.garantia?.prazoDias ?? null, recebidaEm),
        decisao: null,
      };
    }
    const criada = await tx.criarOrdemServico({
      ...comando,
      retornoGarantia,
      hashConteudo,
      recebidaEm,
      reciboVersao: 1,
      reciboConteudo: conteudoDoRecibo({
        situacao: 'RECEBIDA',
        cliente: comando.cliente,
        aparelho: comando.aparelho,
        defeitoRelatado: comando.defeitoRelatado,
        checklist: comando.checklist,
        custodiaAbertaEm: recebidaEm,
      }),
    });

    await tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
      acao: 'ABRIR_OS_RECEPCAO',
      entidade: 'ORDEM_SERVICO',
      entidadeId: criada.id,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: context.empresaId,
      filialId: context.filialId,
      antes: {},
      depois: {
        situacao: 'RECEBIDA',
        custodia: { tipo: 'RECEBIMENTO_FILIAL' },
        recibo: { versao: 1 },
        checklist: { quantidadeItens: comando.checklist.length },
        aparelho: {
          quantidadeIdentificadores: comando.aparelho.identificadores.length,
        },
      },
    });
    if (retornoGarantia) await tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
      acao: 'REGISTRAR_RETORNO_GARANTIA_OS', entidade: 'OS_GARANTIA', entidadeId: criada.id,
      resultado: 'SUCESSO', escopo: 'OPERACIONAL', empresaId: context.empresaId, filialId: context.filialId,
      antes: {}, depois: {
          origemId: retornoGarantia.origemId,
          raizId: retornoGarantia.raizId,
          vigencia: retornoGarantia.vigencia,
          titularidadeDivergente: retornoGarantia.titularidadeDivergente,
      },
    });
    return { ordemServico: ordemServicoPublica(criada), repetido: false };
  }

  decidirGarantia(context: TenantAuthorizationContext, osId: string, input: unknown) {
    escrita(context);
    this.exigirAdministradorParaCorrecao(context);
    idValido(osId, 'Ordem de serviço');
    const comando = normalizarDecisaoGarantia(input);
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const os = await tx.bloquearOrdemServico(osId);
      const anterior = os.decisaoGarantia;
      if (anterior?.chaveIdempotencia === comando.chaveIdempotencia &&
          anterior.decididaPor === context.usuarioId && anterior.resultado === comando.resultado &&
          anterior.diagnostico === comando.diagnostico && anterior.justificativa === comando.justificativa &&
          anterior.servicosCobertos === comando.servicosCobertos)
        return { repetido: true };
      if (os.situacao !== 'EM_DIAGNOSTICO' || !os.retornoGarantia || anterior)
        throw new ApplicationError('CONFLICT', 'A OS não está disponível para análise de cobertura.');
      await tx.decidirGarantia(osId, { ...comando, decididaPor: context.usuarioId, decididaEm: new Date().toISOString() });
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'DECIDIR_COBERTURA_GARANTIA_OS', entidade: 'OS_GARANTIA', entidadeId: osId,
        resultado: 'SUCESSO', escopo: 'OPERACIONAL', empresaId: context.empresaId, filialId: context.filialId,
        antes: { cobertura: null }, depois: { cobertura: comando.resultado, justificativa: minimizeAuditText(comando.justificativa) },
      });
      return { repetido: false };
    });
  }

  publicarProposta(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    return this.ordens.transaction(context, (tx) =>
      this.publicarNaTransacao(tx, context, osId, input),
    );
  }

  /** Reutilizável por integrações posteriores: participante na transação do chamador. */
  async publicarNaTransacao(
    tx: OrdemServicoTransaction,
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ): Promise<ResultadoPublicacaoProposta> {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    const comando = normalizarProposta(input);
    const hashConteudo = hashProposta(context.filialId, comando);

    await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
    const existente = await tx.buscarPropostaPorChave(
      comando.chaveIdempotencia,
    );
    if (existente) {
      if (
        existente.osId !== osId ||
        existente.hashConteudo !== hashConteudo ||
        existente.publicadaPor !== context.usuarioId
      )
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência reutilizada com conteúdo incompatível.',
        );
      return {
        proposta: propostaPublica(existente),
        ordemServicoSituacao: existente.ordemServicoSituacao,
        repetido: true,
      };
    }

    const osAtual = await tx.bloquearOrdemServico(osId);
    if (osAtual.retornoGarantia && !osAtual.decisaoGarantia)
      throw new ApplicationError('CONFLICT', 'Registre a análise de cobertura antes de publicar a proposta.');
    if (osAtual.decisaoGarantia?.resultado === 'COBERTA' &&
        (comando.valorTotal !== '0.00' || comando.incluirTaxaDiagnostico || comando.tipo !== 'ORCAMENTO'))
      throw new ApplicationError('CONFLICT', 'O reparo coberto exige proposta sem cobrança.');
    if (comando.incluirTaxaDiagnostico) {
      const taxa = await tx.taxaDiagnosticoAtiva(osId);
      if (!taxa || centavos(taxa) === 0n)
        throw new ApplicationError('CONFLICT', 'Registre consentimento expresso antes do início da avaliação.');
      comando.taxaDiagnostico = { valor: taxa, autorizadaPreviamente: true };
    }
    const anterior = await tx.buscarPropostaVigente(osId);
    const pago = valorMonetario(
      (await tx.estadoFinanceiro(osId)).recebidoLiquido,
      'Total pago',
      true,
    ).centavos;
    if (valorMonetario(comando.valorTotal, 'Valor total', true).centavos < pago)
      throw new ApplicationError(
        'CONFLICT',
        'A proposta não pode ser inferior ao total já pago.',
      );
    if (anterior) {
      if (!['AGUARDANDO_DECISAO', 'AUTORIZADA', 'EM_EXECUCAO'].includes(osAtual.situacao) || !['AGUARDANDO_DECISAO', 'AUTORIZADA'].includes(anterior.situacao))
        throw new ApplicationError('CONFLICT', 'A versão vigente não permite nova publicação.');
      if (JSON.stringify({ tipo: anterior.tipo, diagnostico: anterior.diagnostico, itens: anterior.itens, valorTotal: anterior.valorTotal, condicoes: anterior.condicoes, condicoesGarantia: anterior.condicoesGarantia, terceirizacoes: anterior.terceirizacoes, taxa: anterior.taxaDiagnostico }) === JSON.stringify({ tipo: comando.tipo, diagnostico: comando.diagnostico, itens: comando.itens, valorTotal: comando.valorTotal, condicoes: comando.condicoes, condicoesGarantia: comando.condicoesGarantia, terceirizacoes: comando.terceirizacoes, taxa: comando.taxaDiagnostico }))
        throw new ApplicationError('CONFLICT', 'A nova versão deve alterar o conteúdo da proposta.');
      await tx.substituirProposta(anterior.id);
    }
    if (osAtual.situacao !== 'AGUARDANDO_DECISAO')
      validarTransicao(osAtual.situacao, 'AGUARDANDO_DECISAO');
    if (anterior)
      await tx.atualizarSituacao(osId, osAtual.situacao, 'AGUARDANDO_DECISAO');

    const criada = await tx.criarProposta({
      ...comando,
      osId,
      numeroVersao: (anterior?.numeroVersao ?? 0) + 1,
      situacao: 'AGUARDANDO_DECISAO',
      hashConteudo,
    });
    if (!anterior)
      await tx.atualizarSituacao(osId, osAtual.situacao, 'AGUARDANDO_DECISAO');

    const recibo = await tx.consultarReciboAtual(osId);
    const linksRevogados = anterior
      ? await tx.linksRevogadosNaPublicacao(osId, criada.numeroVersao)
      : [];
    await tx.registrarRecibo(
      osId,
      (recibo?.versao ?? 0) + 1,
      conteudoDoRecibo({
        situacao: 'AGUARDANDO_DECISAO',
        cliente: osAtual.cliente,
        aparelho: osAtual.aparelho,
        defeitoRelatado: osAtual.defeitoRelatado,
        checklist: osAtual.checklist,
        custodiaAbertaEm: osAtual.custodia[0].ocorridoEm,
        proposta: {
          numeroVersao: criada.numeroVersao,
          tipo: criada.tipo,
          diagnostico: criada.diagnostico,
          taxaDiagnostico: criada.taxaDiagnostico,
          itens: criada.itens,
          valorTotal: criada.valorTotal,
          condicoes: criada.condicoes,
          condicoesGarantia: criada.condicoesGarantia,
          terceirizacoes: criada.terceirizacoes,
        },
      }),
    );

    await tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
      acao: 'PUBLICAR_PROPOSTA_OS',
      entidade: 'ORDEM_SERVICO',
      entidadeId: osId,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: context.empresaId,
      filialId: context.filialId,
      antes: { situacao: osAtual.situacao },
      depois: {
        situacao: 'AGUARDANDO_DECISAO',
        ...(anterior ? { recibo: { versao: (recibo?.versao ?? 0) + 1 } } : {}),
        ...(anterior ? { linksRevogados } : {}),
        proposta: {
          id: criada.id,
          numeroVersao: criada.numeroVersao,
          tipo: criada.tipo,
          valorTotal: criada.valorTotal,
          quantidadeItens: criada.itens.length,
        },
      },
    });

    return {
      proposta: propostaPublica(criada),
      ordemServicoSituacao: 'AGUARDANDO_DECISAO',
      repetido: false,
    };
  }

  registrarPagamento(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    escrita(context);
    osId = uuid(osId, 'Ordem de serviço');
    const comando = normalizarPagamento(input);
    const hashConteudo = hashPagamento(context.filialId, osId, comando);
    return this.ordens.transaction(context, async (tx) => {
      // Mesma ordem de locks dos outros comandos: chave, OS, caixa.
      await tx.caixa.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const existente = await tx.caixa.buscarComando(comando.chaveIdempotencia);
      if (existente) {
        if (
          existente.tipo !== 'PAGAMENTO_OS' ||
          existente.hashConteudo !== hashConteudo ||
          existente.atorUsuarioId !== context.usuarioId ||
          existente.filialId !== context.filialId
        )
          throw new ApplicationError(
            'CONFLICT',
            'Chave de idempotência reutilizada com conteúdo incompatível.',
          );
        return { ...existente.resultado, repetido: true };
      }
      const os = await tx.bloquearOrdemServico(osId);
      const financeiro = await tx.estadoFinanceiro(osId);
      if (!financeiro.propostaId || financeiro.numeroVersao !== comando.numeroVersao || financeiro.pendenteDiscriminacao ||
          !['AUTORIZADA','EM_EXECUCAO','EM_TERCEIRO','PRONTA_PARA_RETIRADA','RECUSADA_AGUARDANDO_RETIRADA','ENCERRADA'].includes(os.situacao))
        throw new ApplicationError('CONFLICT', 'A OS não está disponível para este recebimento.');
      const pago = centavos(financeiro.recebidoLiquido);
      const total = centavos(financeiro.valorDevido);
      const valor = valorMonetario(comando.valor, 'Valor', false).centavos;
      if (pago + valor > total)
        throw new ApplicationError(
          'CONFLICT',
          'Pagamento superior ao saldo restante da OS.',
        );
      await tx.caixa.bloquearCaixaAberto(comando.caixaId);
      await tx.caixa.criarChave({
        ...comando,
        filialId: context.filialId,
        tipo: 'PAGAMENTO_OS',
        hashConteudo,
      });
      const movimento = await tx.caixa.registrarPagamentoOs({
        id: randomUUID(),
        osId,
        caixaId: comando.caixaId,
        meio: comando.meio,
        valor: comando.valor,
        chaveIdempotencia: comando.chaveIdempotencia,
      });
      const resultado = {
        pagamento: {
          id: movimento.id,
          osId,
          caixaId: movimento.caixaId,
          valor: movimento.valor,
          meio: movimento.meio,
          atorUsuarioId: movimento.atorUsuarioId,
          ocorridoEm: movimento.ocorridoEm.toISOString(),
          propostaId: financeiro.propostaId,
          numeroVersao: financeiro.numeroVersao,
        },
        valorTotal: financeiro.valorDevido,
        totalPago: formatarCentavos(pago + valor),
        saldoRestante: formatarCentavos(total - pago - valor),
      };
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'RECEBER_PAGAMENTO_OS',
        entidade: 'CAIXA_MOVIMENTO',
        entidadeId: movimento.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: { totalPago: formatarCentavos(pago) },
        depois: resultado,
      });
      await tx.caixa.gravarResultado(comando.chaveIdempotencia, resultado);
      return { ...resultado, repetido: false };
    });
  }

  consultarPagamentos(context: TenantAuthorizationContext, osId: string) {
    escrita(context);
    osId = uuid(osId, 'Ordem de serviço');
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearOrdemServico(osId);
      const financeiro = await tx.estadoFinanceiro(osId);
      const saldo = saldos(centavos(financeiro.valorDevido), centavos(financeiro.recebidoLiquido));
      return {
        pagamentos: await tx.listarPagamentos(osId),
        valorTotal: financeiro.propostaId ? financeiro.valorDevido : null,
        totalPago: financeiro.recebidoLiquido,
        saldoRestante: financeiro.propostaId && !financeiro.pendenteDiscriminacao ? saldo.saldoRestante : null,
        valorADevolver: financeiro.pendenteDiscriminacao ? null : saldo.valorADevolver,
        taxaDevida: financeiro.taxaDevida,
        valorServico: financeiro.valorServico,
        limiteServicoRecusa: financeiro.limiteServicoRecusa,
        pendenteDiscriminacao: financeiro.pendenteDiscriminacao,
      };
    });
  }

  registrarEventoFinanceiro(context: TenantAuthorizationContext, osId: string, input: unknown) {
    escrita(context);
    osId = uuid(osId, 'Ordem de serviço');
    const comando = normalizarEventoFinanceiro(input);
    if (!['CONSENTIR_DIAGNOSTICO', 'REVOGAR_DIAGNOSTICO'].includes(comando.tipo))
      this.exigirAdministradorParaCorrecao(context);
    return this.ordens.transaction(context, async tx => {
      if (comando.pagamentoId) await tx.caixa.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const anterior = await tx.eventoFinanceiroPorChave(comando.chaveIdempotencia);
      if (anterior) {
        const mesmosDados = Object.entries(comando.dados).every(([campo, valor]) => Object.entries(anterior.dados).some(([chave, anterior]) => chave === campo && anterior === valor));
        if (anterior.osId !== osId || anterior.atorUsuarioId !== context.usuarioId || anterior.tipo !== comando.tipo ||
            anterior.valor !== comando.valor || anterior.pagamentoId !== comando.pagamentoId || !mesmosDados)
          throw new ApplicationError('CONFLICT', 'Chave de idempotência reutilizada com conteúdo incompatível.');
        return { evento: eventoPublico(anterior), repetido: true };
      }

      const os = await tx.bloquearOrdemServico(osId);
      const financeiro = await tx.estadoFinanceiro(osId);
      const valor = centavos(comando.valor ?? '0.00');
      if (['CONSENTIR_DIAGNOSTICO', 'REVOGAR_DIAGNOSTICO'].includes(comando.tipo) && os.situacao !== 'RECEBIDA')
        throw new ApplicationError('CONFLICT', 'Consentimento e revogação exigem avaliação ainda não iniciada.');
      if (comando.tipo === 'REVOGAR_DIAGNOSTICO' || comando.tipo === 'REDUZIR_DIAGNOSTICO') {
        const taxa = await tx.taxaDiagnosticoAtiva(osId);
        if (!taxa || centavos(taxa) <= valor)
          throw new ApplicationError('CONFLICT', 'Não há taxa de diagnóstico ativa para esta alteração.');
      }
      if (comando.tipo === 'AJUSTAR_VALOR_SERVICO' &&
          (valor >= centavos(financeiro.valorServico) || financeiro.numeroVersao !== comando.dados.numeroVersao ||
            (await tx.buscarPropostaVigente(osId))?.situacao !== 'AUTORIZADA'))
        throw new ApplicationError('CONFLICT', 'O ajuste deve reduzir o valor da proposta autorizada.');
      if (comando.tipo === 'DEFINIR_SERVICO_NA_RECUSA' && (os.situacao !== 'RECUSADA_AGUARDANDO_RETIRADA' ||
          centavos(financeiro.limiteServicoRecusa) === 0n || valor > centavos(financeiro.limiteServicoRecusa)))
        throw new ApplicationError('CONFLICT', 'O valor deve respeitar o limite do serviço autorizado anteriormente.');

      let movimentoId: string | null = null;
      if (comando.pagamentoId) movimentoId = await this.compensarPagamento(tx, context, os, financeiro, comando);
      const evento = await this.gravarEventoFinanceiro(tx, context, osId, comando, movimentoId, financeiro);
      if (movimentoId) await tx.caixa.gravarResultado(comando.chaveIdempotencia, { eventoId: evento.id, movimentoId, osId });
      return { evento: eventoPublico(evento), repetido: false };
    });
  }

  private async compensarPagamento(tx: OrdemServicoTransaction, context: FilialAuthorizationContext,
    os: OrdemServicoPersistida, financeiro: EstadoFinanceiro, comando: ComandoFinanceiro) {
    const pagamento = (await tx.listarPagamentos(os.id)).find(item => item.id === comando.pagamentoId);
    if (!pagamento) throw new ApplicationError('NOT_FOUND', 'Pagamento original não encontrado nesta OS.');
    const valor = centavos(comando.valor!);
    if (valor > centavos(pagamento.valor) - centavos(await tx.compensadoPorPagamento(pagamento.id)))
      throw new ApplicationError('CONFLICT', 'Valor excede o saldo do pagamento original.');
    const devolucao = comando.tipo === 'DEVOLVER_PAGAMENTO';
    const recebidoDepois = centavos(financeiro.recebidoLiquido) - valor;
    const devido = centavos(financeiro.valorDevido);
    if (devolucao && (financeiro.pendenteDiscriminacao || recebidoDepois < devido))
      throw new ApplicationError('CONFLICT', 'O valor excede o saldo a devolver.');
    if (!devolucao && os.situacao === 'ENCERRADA' && recebidoDepois < devido && !comando.dados.confirmaSaldoPendente)
      throw new ApplicationError('CONFLICT', 'Confirme que a retificação deixa saldo pendente na OS encerrada.');
    const caixaId = devolucao ? comando.dados.caixaId! : pagamento.caixaId;
    if (!devolucao && (await tx.caixa.consultar(caixaId)).fechadoEm) return null;
    await tx.caixa.bloquearCaixaAberto(caixaId);
    if (pagamento.meio === 'DINHEIRO' && valor > centavos(await tx.caixa.saldoDinheiro(caixaId)))
      throw new ApplicationError('CONFLICT', 'Saldo em dinheiro insuficiente no caixa escolhido.');
    const tipo = devolucao ? 'DEVOLUCAO_OS' : 'RETIFICACAO_OS';
    await tx.caixa.criarChave({ chaveIdempotencia: comando.chaveIdempotencia, filialId: context.filialId, caixaId, tipo,
      hashConteudo: createHash('sha256').update(JSON.stringify({ osId: os.id, tipo, caixaId, pagamentoId: pagamento.id, valor: comando.valor })).digest('hex') });
    const movimento = await tx.caixa.registrarCompensacaoOs({ id: randomUUID(), chaveIdempotencia: comando.chaveIdempotencia,
      tipo, caixaId, osId: os.id, meio: pagamento.meio, valor: comando.valor! });
    return movimento.id;
  }

  private async gravarEventoFinanceiro(tx: OrdemServicoTransaction, context: FilialAuthorizationContext,
    osId: string, comando: ComandoFinanceiro, movimentoId: string | null, antes: EstadoFinanceiro) {
    const evento = await tx.registrarEventoFinanceiro({ ...comando, id: randomUUID(), osId, movimentoId });
    const depois = await tx.estadoFinanceiro(osId);
    await tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId }, acao: evento.tipo,
      entidade: 'OS_EVENTO_FINANCEIRO', entidadeId: evento.id, resultado: 'SUCESSO', escopo: 'OPERACIONAL',
      empresaId: context.empresaId, filialId: context.filialId,
      antes: { valorDevido: antes.valorDevido, recebidoLiquido: antes.recebidoLiquido },
      depois: { osId, valor: evento.valor, pagamentoId: evento.pagamentoId, movimentoId,
        valorDevido: depois.valorDevido, recebidoLiquido: depois.recebidoLiquido,
        ...(evento.dados.motivo ? { motivo: minimizeAuditText(evento.dados.motivo) } : {}) },
    });
    return evento;
  }

  consumirPeca(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    escrita(context);
    osId = uuid(osId, 'Ordem de serviço');
    const comando = normalizarUsoPeca(input);
    const hashConteudo = hashUsoPeca(context.filialId, osId, comando);
    return this.ordens.transaction(context, async (tx) => {
      const os = await this.exigirAutorParaPeca(tx, context, osId);
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const existente = await tx.buscarUsoPecaPorChave(
        comando.chaveIdempotencia,
      );
      if (existente) {
        if (
          existente.osId !== osId ||
          existente.filialId !== context.filialId ||
          existente.hashConteudo !== hashConteudo ||
          existente.atorUsuarioId !== context.usuarioId
        )
          throw new ApplicationError(
            'CONFLICT',
            'Chave de idempotência reutilizada com conteúdo incompatível.',
          );
        return { uso: usoPecaPublico(existente), repetido: true };
      }

      await this.exigirVersaoVigenteAutorizada(tx, osId, comando.numeroVersao);
      if (os.situacao !== 'EM_EXECUCAO')
        throw new ApplicationError(
          'CONFLICT',
          'A peça só pode ser usada com a OS em execução.',
        );
      const proposta = await tx.buscarPropostaVigente(osId);
      if (!proposta)
        throw new ApplicationError('CONFLICT', 'Proposta indisponível.');

      const resultadoEstoque = await this.estoque.registrarConsumoOsNaTransacao(
        tx.estoque,
        context,
        {
          tipo: 'SAIDA',
          produtoId: comando.produtoId,
          localId: comando.localId,
          classificacao: 'PROPRIO_LOJA',
          quantidade: comando.quantidade,
          ...(comando.unidadesIds
            ? { unidadesIds: comando.unidadesIds }
            : {}),
          destino: 'Consumo em OS',
          operacaoVinculadaId: osId,
          chaveIdempotencia: comando.chaveIdempotencia,
        },
        true,
      );
      if (resultadoEstoque.repetido)
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência já utilizada.',
        );

      const uso = await tx.registrarUsoPeca({
        ...comando,
        osId,
        propostaId: proposta.id,
        movimentoEstoqueId: resultadoEstoque.movimento.id,
        ocorridoEm: resultadoEstoque.movimento.ocorridoEm,
        hashConteudo,
      });

      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CONSUMIR_PECA_OS',
        entidade: 'ORDEM_SERVICO_PECA',
        entidadeId: uso.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: {},
        depois: {
          osId,
          propostaId: proposta.id,
          numeroVersao: comando.numeroVersao,
          produtoId: comando.produtoId,
          localId: comando.localId,
          quantidade: comando.quantidade,
          unidadesIds: uso.unidadesIds,
          movimentoEstoqueId: uso.movimentoEstoqueId,
        },
      });

      return { uso: usoPecaPublico(uso), repetido: false };
    });
  }

  listarPecas(context: TenantAuthorizationContext, osId: string, input: unknown) {
    if (context.scope !== 'FILIAL')
      throw new ApplicationError('AUTHORIZATION', 'Filial obrigatória.');
    osId = uuid(osId, 'Ordem de serviço');
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some(
        (campo) => !['pagina', 'limite', 'limiteHistorico'].includes(campo),
      )
    )
      throw new ApplicationError('VALIDATION', 'Paginação inválida.');
    const query = input as Record<string, unknown>;
    return this.ordens.listarPecas(
      context,
      osId,
      this.inteiro(query.pagina, 1, 100000),
      this.inteiro(query.limite, 20, 100),
      this.inteiro(query.limiteHistorico, 20, 100),
    );
  }

  estornarPeca(context: TenantAuthorizationContext, osId: string, usoId: string, input: unknown) {
    escrita(context);
    this.exigirAdministradorParaCorrecao(context);
    osId = uuid(osId, 'Ordem de serviço');
    usoId = uuid(usoId, 'Uso da peça');
    const comando = normalizarEstornoPeca(input);
    const hashConteudo = hashCorrecaoPeca('ESTORNO_PECA_OS', context.filialId, osId, usoId, comando);
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const existente = await tx.buscarEstornoPorChave(comando.chaveIdempotencia);
      if (existente) {
        if (existente.osId !== osId || existente.usoId !== usoId
          || existente.hashConteudo !== hashConteudo
          || existente.atorUsuarioId !== context.usuarioId)
          throw new ApplicationError('CONFLICT', 'Chave de idempotência reutilizada com conteúdo incompatível.');
        const conferencias = await tx.listarConferenciasDoEstorno(existente.id);
        return { estorno: estornoPublico(existente), conferencia: this.resumoConferencia(existente, conferencias), repetido: true };
      }
      const os = await tx.bloquearOrdemServico(osId);
      if (['PRONTA_PARA_RETIRADA', 'ENCERRADA'].includes(os.situacao))
        throw new ApplicationError('CONFLICT', 'OS concluída não permite estorno de peça.');
      await tx.bloquearCorrecao('uso', usoId);
      const uso = await tx.buscarUsoPecaPorId(usoId);
      if (!uso || uso.osId !== osId)
        throw new ApplicationError('NOT_FOUND', 'Uso de peça não encontrado.');
      const anteriores = await tx.listarEstornosDoUso(usoId);
      const total = anteriores.reduce((sum, item) => sum + item.quantidade, 0);
      if (total + comando.quantidade > uso.quantidade)
        throw new ApplicationError('CONFLICT', 'Quantidade excede o uso ainda não estornado.');
      validarUnidadesCorrecao(
        comando.unidadesIds, uso.unidadesIds,
        anteriores.flatMap((item) => item.unidadesIds),
      );
      const estorno = await tx.registrarEstornoPeca({
        ...comando, osId, usoId, movimentoSaidaId: uso.movimentoEstoqueId, hashConteudo,
      });
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'ESTORNAR_PECA_OS', entidade: 'ORDEM_SERVICO_PECA_ESTORNO',
        entidadeId: estorno.id, resultado: 'SUCESSO', escopo: 'OPERACIONAL',
        empresaId: context.empresaId, filialId: context.filialId,
        antes: {}, depois: {
          osId, usoId, movimentoSaidaId: uso.movimentoEstoqueId,
          quantidade: comando.quantidade, unidadesIds: estorno.unidadesIds,
        },
      });
      return { estorno: estornoPublico(estorno), conferencia: this.resumoConferencia(estorno, []), repetido: false };
    });
  }

  conferirPeca(context: TenantAuthorizationContext, osId: string, estornoId: string, input: unknown) {
    escrita(context);
    this.exigirAdministradorParaCorrecao(context);
    osId = uuid(osId, 'Ordem de serviço');
    estornoId = uuid(estornoId, 'Estorno');
    const comando = normalizarConferenciaPeca(input);
    const hashConteudo = hashCorrecaoPeca('CONFERENCIA_PECA_OS', context.filialId, osId, estornoId, comando);
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const existente = await tx.buscarConferenciaPorChave(comando.chaveIdempotencia);
      if (existente) {
        if (existente.osId !== osId || existente.estornoId !== estornoId
          || existente.hashConteudo !== hashConteudo
          || existente.atorUsuarioId !== context.usuarioId)
          throw new ApplicationError('CONFLICT', 'Chave de idempotência reutilizada com conteúdo incompatível.');
        return { conferencia: conferenciaPublica(existente), repetido: true };
      }
      await tx.bloquearOrdemServico(osId);
      await tx.bloquearCorrecao('estorno', estornoId);
      const estorno = await tx.buscarEstornoPorId(estornoId);
      if (!estorno || estorno.osId !== osId)
        throw new ApplicationError('NOT_FOUND', 'Estorno não encontrado.');
      const anteriores = await tx.listarConferenciasDoEstorno(estornoId);
      const total = anteriores.reduce((sum, item) => sum + item.quantidade, 0);
      if (total + comando.quantidade > estorno.quantidade)
        throw new ApplicationError('CONFLICT', 'Quantidade excede o estorno pendente.');
      validarUnidadesCorrecao(
        comando.unidadesIds, estorno.unidadesIds,
        anteriores.flatMap((item) => item.unidadesIds),
      );
      const uso = await tx.buscarUsoPecaPorId(estorno.usoId);
      if (!uso || uso.osId !== osId)
        throw new ApplicationError('CONFLICT', 'Uso original indisponível.');
      const movimento = comando.condicao === 'APTA'
        ? await this.estoque.registrarDevolucaoOsNaTransacao(tx.estoque, context, {
            tipo: 'ENTRADA', produtoId: uso.produtoId,
            localId: comando.localId,
            classificacao: 'PROPRIO_LOJA', quantidade: comando.quantidade,
            ...(comando.unidadesIds ? { unidadesIds: comando.unidadesIds } : {}),
            origem: 'Devolução de peça de OS', operacaoVinculadaId: estornoId,
            chaveIdempotencia: comando.chaveIdempotencia,
          })
        : null;
      if (movimento?.repetido)
        throw new ApplicationError('CONFLICT', 'Chave de idempotência já utilizada.');
      const conferencia = await tx.registrarConferenciaPeca({
        ...comando, osId, usoId: estorno.usoId, estornoId,
        movimentoEntradaId: movimento?.movimento.id ?? null,
        ...(movimento ? { ocorridoEm: movimento.movimento.ocorridoEm } : {}),
        hashConteudo,
      });
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CONFERIR_PECA_OS', entidade: 'ORDEM_SERVICO_PECA_CONFERENCIA',
        entidadeId: conferencia.id, resultado: 'SUCESSO', escopo: 'OPERACIONAL',
        empresaId: context.empresaId, filialId: context.filialId,
        antes: {}, depois: {
          osId, usoId: estorno.usoId, estornoId,
          condicao: conferencia.condicao, quantidade: conferencia.quantidade,
          unidadesIds: conferencia.unidadesIds, localId: conferencia.localId,
          movimentoEntradaId: conferencia.movimentoEntradaId,
        },
      });
      return { conferencia: conferenciaPublica(conferencia), repetido: false };
    });
  }

  private resumoConferencia(estorno: EstornoPecaPersistido, conferencias: ConferenciaPecaPersistida[]) {
    const apta = conferencias.filter((item) => item.condicao === 'APTA')
      .reduce((sum, item) => sum + item.quantidade, 0);
    const inapta = conferencias.filter((item) => item.condicao === 'INAPTA')
      .reduce((sum, item) => sum + item.quantidade, 0);
    return { apta, inapta, pendente: estorno.quantidade - apta - inapta };
  }

  private exigirAdministradorParaCorrecao(context: FilialAuthorizationContext) {
    if (context.perfil !== 'ADMINISTRADOR')
      throw new ApplicationError('AUTHORIZATION', 'Correção de peça exige Administrador da filial.');
  }

  decidirPresencial(context: TenantAuthorizationContext, osId: string, input: unknown) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    const comando = normalizarDecisao(input, true);
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      return tx.decidirPresencial({ osId, ...comando });
    });
  }

  emitirLink(context: TenantAuthorizationContext, osId: string,
    propostaId: string, input: unknown) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    idValido(propostaId, 'Proposta');
    const chaveIdempotencia = normalizarChave(input);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(chaveIdempotencia);
      const resultado = await tx.emitirLink({ osId, propostaId, chaveIdempotencia, tokenHash });
      return { ...resultado, token: resultado.repetido ? null : token };
    });
  }

  revogarLink(context: TenantAuthorizationContext, osId: string,
    linkId: string, input: unknown) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    idValido(linkId, 'Link');
    const chaveIdempotencia = normalizarChave(input);
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(chaveIdempotencia);
      return tx.revogarLink({ osId, linkId, chaveIdempotencia });
    });
  }

  iniciarDiagnostico(
    context: TenantAuthorizationContext,
    osId: string,
  ) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    return this.ordens.transaction(context, async (tx) => {
      const os = await this.exigirAutorTecnico(tx, context, osId);
      validarTransicao(os.situacao, 'EM_DIAGNOSTICO');
      await tx.atualizarSituacao(osId, os.situacao, 'EM_DIAGNOSTICO');
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'INICIAR_DIAGNOSTICO_OS',
        entidade: 'ORDEM_SERVICO_TECNICO',
        entidadeId: osId,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: { situacao: os.situacao },
        depois: { situacao: 'EM_DIAGNOSTICO' },
      });
      return { ordemServicoId: osId, situacao: 'EM_DIAGNOSTICO' as const };
    });
  }

  iniciarExecucao(
    context: TenantAuthorizationContext,
    osId: string,
  ) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    return this.ordens.transaction(context, async (tx) => {
      const os = await this.exigirAutorTecnico(tx, context, osId);
      if (os.situacao === 'EM_TERCEIRO')
        throw new ApplicationError(
          'CONFLICT',
          'Registre o retorno do prestador para retomar a execução.',
        );
      const proposta = await tx.buscarPropostaVigente(osId);
      if (!proposta)
        throw new ApplicationError(
          'CONFLICT',
          'A OS não possui proposta autorizada vigente.',
        );
      await this.exigirVersaoVigenteAutorizada(
        tx,
        osId,
        proposta.numeroVersao,
      );
      validarTransicao(os.situacao, 'EM_EXECUCAO');
      await tx.atualizarSituacao(osId, os.situacao, 'EM_EXECUCAO');
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'INICIAR_EXECUCAO_OS',
        entidade: 'ORDEM_SERVICO_TECNICO',
        entidadeId: osId,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: { situacao: os.situacao },
        depois: {
          situacao: 'EM_EXECUCAO',
          proposta: { numeroVersao: proposta.numeroVersao },
        },
      });
      return { ordemServicoId: osId, situacao: 'EM_EXECUCAO' as const };
    });
  }

  atribuirTecnico(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    if (context.perfil !== 'ADMINISTRADOR')
      throw new ApplicationError(
        'AUTHORIZATION',
        'A atribuição de técnico só pode ser feita pelo administrador.',
      );
    const { usuarioId } = normalizarAtribuicaoTecnico(input);
    return this.ordens.transaction(context, async (tx) => {
      const os = await tx.bloquearOrdemServico(osId);
      if (os.tecnicoUsuarioId === usuarioId)
        return {
          ordemServico: ordemServicoPublica(os),
          repetido: true,
        };
      const tecnico = await tx.consultarUsuarioParaTecnico({
        usuarioId,
        empresaId: context.empresaId,
        filialId: context.filialId,
      });
      if (!tecnico)
        throw new ApplicationError(
          'AUTHORIZATION',
          'O técnico informado deve pertencer à filial da empresa autorizada.',
        );
      const atualizado = await tx.atribuirTecnico({
        osId,
        tecnicoUsuarioId: usuarioId,
        atribuidoPor: context.usuarioId,
        atribuidoEm: new Date(),
      });
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'ATRIBUIR_TECNICO_OS',
        entidade: 'ORDEM_SERVICO_TECNICO',
        entidadeId: osId,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: {
          tecnicoUsuarioId: os.tecnicoUsuarioId,
          tecnicoAtribuidoPor: os.tecnicoAtribuidoPor,
          tecnicoAtribuidoEm: os.tecnicoAtribuidoEm?.toISOString() ?? null,
        },
        depois: {
          tecnicoUsuarioId: atualizado.tecnicoUsuarioId,
          tecnicoAtribuidoPor: atualizado.tecnicoAtribuidoPor,
          tecnicoAtribuidoEm: atualizado.tecnicoAtribuidoEm?.toISOString() ?? null,
        },
      });
      return {
        ordemServico: ordemServicoPublica(atualizado),
        repetido: false,
      };
    });
  }

  registrarSaidaTerceiro(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    return this.registrarMovimentoTerceirizado(
      context,
      osId,
      'SAIDA_TERCEIRO',
      input,
    );
  }

  registrarRetornoFilial(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    return this.registrarMovimentoTerceirizado(
      context,
      osId,
      'RETORNO_FILIAL',
      input,
    );
  }

  concluirServico(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    escrita(context);
    osId = uuid(osId, 'Ordem de serviço');
    const comando = normalizarConclusao(input);
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const os = await this.exigirTecnicoOuAdminNaOs(
        tx,
        context,
        osId,
        'A conclusão exige Administrador ou técnico atribuído.',
      );
      if (os.conclusaoChave) {
        if (
          os.conclusaoChave === comando.chaveIdempotencia &&
          os.conclusao?.numeroVersao === comando.numeroVersao &&
          os.conclusao.resultadoTecnico === comando.resultadoTecnico &&
          os.conclusao.condicaoFinal === comando.condicaoFinal &&
          os.garantia?.prazoDias === comando.garantiaPrazoDias &&
          os.conclusao.concluidaPor === context.usuarioId
        )
          return {
            ordemServicoSituacao: os.situacao,
            garantia: os.garantia,
            repetido: true,
          };
        throw new ApplicationError(
          'CONFLICT',
          'Conclusão já registrada para esta OS.',
        );
      }
      const garantiaPrazoDias = comando.garantiaPrazoDias;
      if (garantiaPrazoDias === undefined)
        throw new ApplicationError('VALIDATION', 'Informe o prazo individual da garantia em dias corridos.');
      validarTransicao(os.situacao, 'PRONTA_PARA_RETIRADA');
      if (
        os.custodia.at(-1)?.tipo !== 'RECEBIMENTO_FILIAL' &&
        os.custodia.at(-1)?.tipo !== 'RETORNO_FILIAL'
      )
        throw new ApplicationError(
          'CONFLICT',
          'O aparelho precisa estar na filial.',
        );
      await this.exigirVersaoVigenteAutorizada(tx, osId, comando.numeroVersao);
      const proposta = await tx.buscarPropostaVigente(osId);
      if (!proposta)
        throw new ApplicationError('CONFLICT', 'Proposta indisponível.');
      const pecasAplicadas = await tx.listarPecasAplicadas(osId);
      const concluidaEm = new Date();
      await tx.concluir({
        osId,
        ...comando,
        propostaId: proposta.id,
        termosGarantia: proposta.condicoesGarantia,
        garantiaPrazoDias,
        concluidaEm,
      });
      const recibo = await tx.consultarReciboAtual(osId);
      const versao = (recibo?.versao ?? 0) + 1;
      const conteudoAnterior = os.recibo?.conteudo as Record<string, unknown>;
      await tx.registrarRecibo(osId, versao, {
        ...conteudoAnterior,
        situacao: 'PRONTA_PARA_RETIRADA',
        conclusao: {
          numeroVersao: comando.numeroVersao,
          resultadoTecnico: comando.resultadoTecnico,
          condicaoFinal: comando.condicaoFinal,
          concluidaEm: concluidaEm.toISOString(),
          pecasAplicadas,
        },
        garantia: {
          propostaId: proposta.id,
          termos: proposta.condicoesGarantia,
          inicioEm: null,
        },
      });
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CONCLUIR_SERVICO_OS',
        entidade: 'ORDEM_SERVICO',
        entidadeId: osId,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: { situacao: os.situacao },
        depois: {
          situacao: 'PRONTA_PARA_RETIRADA',
          recibo: { versao },
          proposta: { id: proposta.id, numeroVersao: proposta.numeroVersao },
        },
      });
      return {
        ordemServicoSituacao: 'PRONTA_PARA_RETIRADA' as const,
        garantia: {
          propostaId: proposta.id,
          termos: proposta.condicoesGarantia,
          inicioEm: null,
          prazoDias: garantiaPrazoDias,
        },
        repetido: false,
      };
    });
  }

  registrarRetirada(
    context: TenantAuthorizationContext,
    osId: string,
    input: unknown,
  ) {
    escrita(context);
    osId = uuid(osId, 'Ordem de serviço');
    const comando = normalizarRetirada(input);
    return this.ordens.transaction(context, async (tx) => {
      await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
      const os = await tx.bloquearOrdemServico(osId);
      if (os.retiradaChave) {
        const excecaoAnterior = await tx.eventoFinanceiroPorChave(comando.chaveIdempotencia);
        if (
          os.retiradaChave === comando.chaveIdempotencia &&
          os.retirada?.recebedorIdentificacao ===
            comando.recebedorIdentificacao &&
          os.retirada.entreguePor === context.usuarioId &&
          excecaoAnterior?.dados.motivo === comando.excecaoFinanceira?.justificativa
        )
          return {
            ordemServicoSituacao: 'ENCERRADA' as const,
            motivoEncerramento: os.motivoEncerramento,
            entregueEm: os.retirada.entregueEm,
            repetido: true,
          };
        throw new ApplicationError(
          'CONFLICT',
          'Retirada já registrada para esta OS.',
        );
      }
      validarTransicao(os.situacao, 'ENCERRADA');
      const financeiro = await tx.estadoFinanceiro(osId);
      if (financeiro.pendenteDiscriminacao)
        throw new ApplicationError('CONFLICT', 'Discrimine o valor devido antes de registrar a retirada.');
      const pendente = centavos(financeiro.valorDevido) > centavos(financeiro.recebidoLiquido);
      if (comando.excecaoFinanceira) {
        this.exigirAdministradorParaCorrecao(context);
        if (!pendente) throw new ApplicationError('CONFLICT', 'A OS não possui saldo a receber.');
        await this.gravarEventoFinanceiro(tx, context, osId, {
          chaveIdempotencia: comando.chaveIdempotencia, tipo: 'EXCECAO_RETIRADA', valor: null, pagamentoId: null,
          dados: { confirmada: true, motivo: comando.excecaoFinanceira.justificativa },
        }, null, financeiro);
      } else if (pendente) {
        throw new ApplicationError('CONFLICT', 'Quite o saldo a receber antes de registrar a retirada.');
      }
      if (
        os.custodia.at(-1)?.tipo !== 'RECEBIMENTO_FILIAL' &&
        os.custodia.at(-1)?.tipo !== 'RETORNO_FILIAL'
      )
        throw new ApplicationError(
          'CONFLICT',
          'O aparelho precisa estar na filial.',
        );
      const reparada = os.situacao === 'PRONTA_PARA_RETIRADA';
      if (reparada && (!os.conclusao || !os.garantia))
        throw new ApplicationError(
          'CONFLICT',
          'Conclusão e garantia indisponíveis.',
        );
      const motivo = reparada ? 'REPARO_REALIZADO' : 'ORCAMENTO_RECUSADO';
      const entregueEm = new Date();
      const evento = await tx.retirar({
        osId,
        situacaoAtual: os.situacao as
          'PRONTA_PARA_RETIRADA' | 'RECUSADA_AGUARDANDO_RETIRADA',
        ...comando,
        motivo,
        entregueEm,
      });
      const recibo = await tx.consultarReciboAtual(osId);
      const versao = (recibo?.versao ?? 0) + 1;
      const conteudoAnterior = os.recibo?.conteudo as Record<string, unknown>;
      await tx.registrarRecibo(osId, versao, {
        ...conteudoAnterior,
        situacao: 'ENCERRADA',
        motivoEncerramento: motivo,
        retirada: {
          recebedorIdentificacao: comando.recebedorIdentificacao,
          entregueEm: entregueEm.toISOString(),
          entreguePor: context.usuarioId,
          custodiaEventoId: evento.id,
        },
        ...(reparada
          ? { garantia: { propostaId: os.garantia?.propostaId, termos: os.garantia?.termos, inicioEm: entregueEm.toISOString() } }
          : {}),
      });
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'REGISTRAR_RETIRADA_OS',
        entidade: 'ORDEM_SERVICO',
        entidadeId: osId,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: { situacao: os.situacao },
        depois: {
          situacao: 'ENCERRADA',
          motivoEncerramento: motivo,
          recibo: { versao },
          custodiaEventoId: evento.id,
        },
      });
      return {
        ordemServicoSituacao: 'ENCERRADA' as const,
        motivoEncerramento: motivo,
        entregueEm,
        repetido: false,
      };
    });
  }

  private registrarMovimentoTerceirizado(
    context: TenantAuthorizationContext,
    osId: string,
    tipo: 'SAIDA_TERCEIRO' | 'RETORNO_FILIAL',
    input: unknown,
  ) {
    escrita(context);
    idValido(osId, 'Ordem de serviço');
    const dados = normalizarDadosCustodia(input, tipo === 'SAIDA_TERCEIRO');
    return this.ordens.transaction(context, async (tx) => {
      const os = await tx.bloquearOrdemServico(osId);
      if (
        context.perfil !== 'ADMINISTRADOR' &&
        os.tecnicoUsuarioId !== context.usuarioId
      )
        throw new ApplicationError(
          'AUTHORIZATION',
          'A terceirização exige técnico atribuído ou administrador.',
        );
      const situacaoNova =
        tipo === 'SAIDA_TERCEIRO' ? 'EM_TERCEIRO' : 'EM_EXECUCAO';
      if (
        tipo === 'SAIDA_TERCEIRO' &&
        !['AUTORIZADA', 'EM_EXECUCAO'].includes(os.situacao)
      )
        throw new ApplicationError(
          'CONFLICT',
          'A OS precisa de proposta autorizada para envio ao prestador.',
        );
      if (tipo === 'RETORNO_FILIAL' && os.situacao !== 'EM_TERCEIRO')
        throw new ApplicationError(
          'CONFLICT',
          'A OS precisa estar em terceiro para registrar o retorno.',
        );
      const proposta = await tx.buscarPropostaVigente(osId);
      if (!proposta)
        throw new ApplicationError(
          'CONFLICT',
          'A OS não possui proposta autorizada vigente.',
        );
      await this.exigirVersaoVigenteAutorizada(
        tx,
        osId,
        proposta.numeroVersao,
      );
      if (tipo === 'SAIDA_TERCEIRO') {
        const prevista = proposta.terceirizacoes.find((item) => item.id === dados.terceirizacaoId);
        if (dados.numeroVersao !== proposta.numeroVersao || !prevista ||
          (prevista.prestadorAcordado !== null &&
            normalizarPrestador(prevista.prestadorAcordado) !== normalizarPrestador(dados.observacao)))
          throw new ApplicationError('CONFLICT', 'A saída não está coberta pela terceirização autorizada na versão vigente.');
      }
      validarTransicao(os.situacao, situacaoNova);
      const evento = await tx.registrarCustodiaEvento({
        osId,
        tipo,
        responsavelUsuarioId: context.usuarioId,
        observacao: dados.observacao,
        numeroVersao: dados.numeroVersao,
        terceirizacaoId: dados.terceirizacaoId,
        ocorridoEm: new Date(),
      });
      await tx.atualizarSituacao(osId, os.situacao, situacaoNova);
      const custodiaAnterior = os.custodia.at(-1)?.tipo ?? null;
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao:
          tipo === 'SAIDA_TERCEIRO'
            ? 'REGISTRAR_SAIDA_TERCEIRO_OS'
            : 'REGISTRAR_RETORNO_TERCEIRO_OS',
        entidade: 'ORDEM_SERVICO_CUSTODIA',
        entidadeId: evento.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: {
          situacao: os.situacao,
          custodiaAnterior,
        },
        depois: {
          situacao: situacaoNova,
          evento: {
            id: evento.id,
            tipo: evento.tipo,
            ocorridoEm: evento.ocorridoEm.toISOString(),
            responsavelUsuarioId: context.usuarioId,
          },
        },
      });
      return { evento, ordemServicoSituacao: situacaoNova };
    });
  }

  async consultarLink(token: unknown) {
    const hash = hashToken(token);
    const proposta = await this.ordens.consultarLink(hash);
    if (!proposta) throw new ApplicationError('NOT_FOUND', 'Link indisponível.');
    const temaPublicado = await this.publicacao.consultarPorLink(hash).catch(() => null);
    return { ...proposta, temaPublicado };
  }

  abrirLogoDoLink(token: unknown, versao: unknown) {
    return this.publicacao.abrirPorLink(hashToken(token), versaoDaMidia(versao));
  }

  decidirLink(token: unknown, input: unknown) {
    const comando = normalizarDecisao(input, false);
    return this.ordens.decidirLink({ tokenHash: hashToken(token), ...comando });
  }

  /** Usar dentro da mesma transação autorizada da ação protegida. */
  async exigirVersaoVigenteAutorizada(tx: OrdemServicoTransaction, osId: string,
    numeroVersao: number): Promise<void> {
    uuid(osId, 'Ordem de serviço');
    if (!Number.isSafeInteger(numeroVersao) || numeroVersao < 1)
      throw new ApplicationError('VALIDATION', 'Número da versão inválido.');
    const os = await tx.bloquearOrdemServico(osId);
    const proposta = await tx.buscarPropostaVigente(osId);
    if (!proposta || proposta.numeroVersao !== numeroVersao
      || proposta.situacao !== 'AUTORIZADA'
      || !['AUTORIZADA','EM_EXECUCAO','EM_TERCEIRO','PRONTA_PARA_RETIRADA'].includes(os.situacao))
      throw new ApplicationError('CONFLICT', 'A versão vigente não está autorizada.');
  }

  private exigirAutorTecnico(
    tx: OrdemServicoTransaction,
    context: FilialAuthorizationContext,
    osId: string,
  ): Promise<OrdemServicoPersistida> {
    return this.exigirTecnicoOuAdminNaOs(
      tx,
      context,
      osId,
      'O diagnóstico exige Administrador ou técnico atribuído.',
    );
  }

  private exigirAutorParaPeca(
    tx: OrdemServicoTransaction,
    context: FilialAuthorizationContext,
    osId: string,
  ): Promise<OrdemServicoPersistida> {
    return this.exigirTecnicoOuAdminNaOs(
      tx,
      context,
      osId,
      'O uso de peças exige Administrador ou técnico atribuído.',
    );
  }

  private async exigirTecnicoOuAdminNaOs(
    tx: OrdemServicoTransaction,
    context: FilialAuthorizationContext,
    osId: string,
    mensagem: string,
  ): Promise<OrdemServicoPersistida> {
    if (
      context.perfil !== 'ADMINISTRADOR' &&
      !(await tx.tecnicoEstaAtribuido(osId, context.usuarioId))
    )
      throw new ApplicationError('AUTHORIZATION', mensagem);
    const os = await tx.bloquearOrdemServico(osId);
    if (
      context.perfil !== 'ADMINISTRADOR' &&
      os.tecnicoUsuarioId !== context.usuarioId
    )
      throw new ApplicationError('AUTHORIZATION', mensagem);
    return os;
  }
}
