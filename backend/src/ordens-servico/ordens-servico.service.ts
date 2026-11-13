import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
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
import { Cpf } from './cpf.js';
import { hashToken, normalizarChave, normalizarDecisao, uuid } from './decisao.js';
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
} from './ordens-servico.repository.js';
import {
  normalizarProposta,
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

function normalizarDadosCustodia(
  input: unknown,
  observacaoObrigatoria: boolean,
): { observacao: string | null } {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ApplicationError('VALIDATION', 'Dados de custódia inválidos.');
  const dados = input as Record<string, unknown>;
  if (Object.keys(dados).some((key) => key !== 'observacao'))
    throw new ApplicationError('VALIDATION', 'Dados de custódia inválidos.');
  if (
    'observacao' in dados &&
    typeof dados.observacao !== 'string'
  )
    throw new ApplicationError('VALIDATION', 'Observação de custódia inválida.');
  const observacao =
    typeof dados.observacao === 'string' ? dados.observacao.trim() || null : null;
  if (
    (observacaoObrigatoria && !observacao) ||
    (observacao !== null && observacao.length > 500)
  )
    throw new ApplicationError('VALIDATION', 'Observação de custódia inválida.');
  return {
    observacao,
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
  };
}

export function ordemServicoPublica(
  os: OrdemServicoPersistida,
): OrdemServicoPublica {
  const {
    chaveIdempotencia: _chave,
    hashConteudo: _hash,
    atorUsuarioId: _ator,
    ...publica
  } = os;
  return publica;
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
  constructor(private readonly ordens: OrdensServicoRepository) {}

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
    const criada = await tx.criarOrdemServico({
      ...comando,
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
    return { ordemServico: ordemServicoPublica(criada), repetido: false };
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
    await this.exigirAutorTecnico(tx, context, osId);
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
    const anterior = await tx.buscarPropostaVigente(osId);
    if (anterior) {
      if (!['AGUARDANDO_DECISAO', 'AUTORIZADA', 'EM_EXECUCAO'].includes(osAtual.situacao) || !['AGUARDANDO_DECISAO', 'AUTORIZADA'].includes(anterior.situacao))
        throw new ApplicationError('CONFLICT', 'A versão vigente não permite nova publicação.');
      if (JSON.stringify({ tipo: anterior.tipo, diagnostico: anterior.diagnostico, itens: anterior.itens, valorTotal: anterior.valorTotal, condicoes: anterior.condicoes, condicoesGarantia: anterior.condicoesGarantia }) === JSON.stringify({ tipo: comando.tipo, diagnostico: comando.diagnostico, itens: comando.itens, valorTotal: comando.valorTotal, condicoes: comando.condicoes, condicoesGarantia: comando.condicoesGarantia }))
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
      validarTransicao(os.situacao, situacaoNova);
      const evento = await tx.registrarCustodiaEvento({
        osId,
        tipo,
        responsavelUsuarioId: context.usuarioId,
        observacao: dados.observacao,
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
    const proposta = await this.ordens.consultarLink(hashToken(token));
    if (!proposta) throw new ApplicationError('NOT_FOUND', 'Link indisponível.');
    return proposta;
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

  private async exigirAutorTecnico(
    tx: OrdemServicoTransaction,
    context: FilialAuthorizationContext,
    osId: string,
  ): Promise<OrdemServicoPersistida> {
    if (
      context.perfil !== 'ADMINISTRADOR' &&
      !(await tx.tecnicoEstaAtribuido(osId, context.usuarioId))
    )
      throw new ApplicationError(
        'AUTHORIZATION',
        'O diagnóstico exige Administrador ou técnico atribuído.',
      );
    const os = await tx.bloquearOrdemServico(osId);
    if (
      context.perfil !== 'ADMINISTRADOR' &&
      os.tecnicoUsuarioId !== context.usuarioId
    )
      throw new ApplicationError(
        'AUTHORIZATION',
        'O diagnóstico exige Administrador ou técnico atribuído.',
      );
    return os;
  }
}
