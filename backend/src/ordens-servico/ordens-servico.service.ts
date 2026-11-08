import { Injectable } from '@nestjs/common';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { validarTransicao, type OrdemServicoSituacao } from './estados.js';
import {
  mascararCpf,
  mascararImei,
  mascararTelefone,
} from './mascaramento.js';
import {
  OrdensServicoRepository,
  type OrdemServicoPersistida,
  type OrdemServicoPublica,
  type OrdemServicoTransaction,
  type PropostaPersistida,
  type PropostaPublica,
  type ResultadoPublicacaoProposta,
  type ResultadoRecepcao,
} from './ordens-servico.repository.js';
import { normalizarProposta, hashDoComando as hashProposta } from './proposta.js';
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

export function comandoDaPersistida(os: OrdemServicoPersistida): ComandoRecepcao {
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

export function ordemServicoPublica(os: OrdemServicoPersistida): OrdemServicoPublica {
  const { chaveIdempotencia: _chave, hashConteudo: _hash, atorUsuarioId: _ator, ...publica } = os;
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

function identificadorAuditavel(identificador: {
  tipo: string;
  valor: string;
}): { tipo: string; valor: string } {
  return {
    tipo: identificador.tipo,
    valor:
      identificador.tipo === 'IMEI'
        ? mascararImei(identificador.valor)
        : identificador.valor,
  };
}

/**
 * Conteúdo do recibo lógico evolutivo não fiscal. Cada mutação relevante da
 * OS gera uma nova versão do recibo na mesma transação; o histórico das
 * versões anteriores permanece preservado (RN-180, RNF-107).
 */
export function conteudoDoRecibo(
  dados: {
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
  },
): Record<string, unknown> {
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

    const criada = await tx.criarOrdemServico({
      ...comando,
      hashConteudo,
      reciboVersao: 1,
      reciboConteudo: conteudoDoRecibo({
        situacao: 'RECEBIDA',
        cliente: comando.cliente,
        aparelho: comando.aparelho,
        defeitoRelatado: comando.defeitoRelatado,
        checklist: comando.checklist,
        custodiaAbertaEm: new Date(),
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
        cliente: {
          cpf: mascararCpf(comando.cliente.cpf),
          nome: comando.cliente.nome,
          telefone: mascararTelefone(comando.cliente.telefone),
        },
        aparelho: {
          marca: comando.aparelho.marca,
          modelo: comando.aparelho.modelo,
          cor: comando.aparelho.cor,
          identificadores: comando.aparelho.identificadores.map(
            identificadorAuditavel,
          ),
        },
        defeitoRelatado: comando.defeitoRelatado,
        checklist: comando.checklist,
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
    const comando = normalizarProposta(input);
    const hashConteudo = hashProposta(context.filialId, comando);

    await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
    const existente = await tx.buscarPropostaPorChave(comando.chaveIdempotencia);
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

    const os = await tx.bloquearOrdemServico(osId);
    validarTransicao(os.situacao, 'AGUARDANDO_DECISAO');
    if ((await tx.contarPropostas(osId)) > 0)
      throw new ApplicationError(
        'CONFLICT',
        'Já existe proposta publicada para esta OS.',
      );

    const criada = await tx.criarProposta({
      ...comando,
      osId,
      numeroVersao: 1,
      situacao: 'AGUARDANDO_DECISAO',
      hashConteudo,
    });
    await tx.atualizarSituacao(osId, os.situacao, 'AGUARDANDO_DECISAO');

    const recibo = await tx.consultarReciboAtual(osId);
    await tx.registrarRecibo(
      osId,
      (recibo?.versao ?? 0) + 1,
      conteudoDoRecibo({
        situacao: 'AGUARDANDO_DECISAO',
        cliente: os.cliente,
        aparelho: os.aparelho,
        defeitoRelatado: os.defeitoRelatado,
        checklist: os.checklist,
        custodiaAbertaEm: os.custodia[0].ocorridoEm,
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
      antes: { situacao: os.situacao },
      depois: {
        situacao: 'AGUARDANDO_DECISAO',
        proposta: {
          id: criada.id,
          numeroVersao: criada.numeroVersao,
          tipo: criada.tipo,
          valorTotal: criada.valorTotal,
          itens: criada.itens,
          taxaDiagnostico: criada.taxaDiagnostico,
        },
      },
    });

    return {
      proposta: propostaPublica(criada),
      ordemServicoSituacao: 'AGUARDANDO_DECISAO',
      repetido: false,
    };
  }
}
