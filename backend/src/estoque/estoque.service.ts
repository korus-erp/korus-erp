import { filtroVenda } from './disponibilidade-venda.js';
import { Injectable } from '@nestjs/common';
import { validarSelecaoUnidades } from './composicao-unidades.js';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import {
  EstoqueRepository,
  type BuscaMovimentos,
  type BuscaSaldos,
  type EstoqueTransaction,
  type MovimentoEstoque,
  type MovimentoEstoquePublico,
  type ResultadoMovimento,
} from './estoque.repository.js';
import {
  calcularDisponivelPosterior,
  classificacaoValida,
  hashDoComando,
  normalizarComando,
  tipoMovimentoValido,
  type MovimentoEstoqueTipo,
} from './movimento.js';

function objeto(value: unknown, campos: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((campo) => !campos.includes(campo))
  )
    throw new ApplicationError('VALIDATION', 'Parâmetros inválidos.');
  return value as Record<string, unknown>;
}

function idValido(id: string, campo = 'Identificador'): void {
  if (typeof id !== 'string' || !isValidUuid(id))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
}

function inteiro(value: unknown, padrao: number, maximo: number): number {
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

function parseBuscaSaldos(input: unknown): BuscaSaldos {
  const query = objeto(input, [
    'paraVenda',
    'localId',
    'produtoId',
    'classificacao',
    'pagina',
    'limite',
  ]);
  const busca: BuscaSaldos = {
    paraVenda: filtroVenda(query.paraVenda),
    pagina: inteiro(query.pagina, 1, 100000),
    limite: inteiro(query.limite, 20, 100),
  };
  if (query.localId !== undefined) {
    idValido(query.localId as string, 'Local');
    busca.localId = (query.localId as string).toLowerCase();
  }
  if (query.produtoId !== undefined) {
    if (typeof query.produtoId !== 'string')
      throw new ApplicationError('VALIDATION', 'Produto inválido.');
    idValido(query.produtoId, 'Produto');
    busca.produtoId = query.produtoId;
  }
  if (query.classificacao !== undefined)
    busca.classificacao = classificacaoValida(query.classificacao);
  return busca;
}

function parseBuscaMovimentos(input: unknown): BuscaMovimentos {
  const query = objeto(input, [
    'localId',
    'produtoId',
    'tipo',
    'classificacao',
    'pagina',
    'limite',
  ]);
  const busca: BuscaMovimentos = {
    pagina: inteiro(query.pagina, 1, 100000),
    limite: inteiro(query.limite, 20, 100),
  };
  if (query.localId !== undefined) {
    idValido(query.localId as string, 'Local');
    busca.localId = (query.localId as string).toLowerCase();
  }
  if (query.produtoId !== undefined) {
    if (typeof query.produtoId !== 'string')
      throw new ApplicationError('VALIDATION', 'Produto inválido.');
    idValido(query.produtoId, 'Produto');
    busca.produtoId = query.produtoId;
  }
  if (query.tipo !== undefined) busca.tipo = tipoMovimentoValido(query.tipo);
  if (query.classificacao !== undefined)
    busca.classificacao = classificacaoValida(query.classificacao);
  return busca;
}

function publico(movimento: MovimentoEstoque): MovimentoEstoquePublico {
  return {
    id: movimento.id,
    unidadesIds: movimento.unidadesIds ?? [],
    localId: movimento.localId ?? null,
    local: movimento.local ?? null,
    empresaId: movimento.empresaId,
    filialId: movimento.filialId,
    produtoId: movimento.produtoId,
    classificacao: movimento.classificacao,
    tipo: movimento.tipo,
    sentido: movimento.sentido,
    quantidade: movimento.quantidade,
    custoUnitario: movimento.custoUnitario,
    origem: movimento.origem,
    destino: movimento.destino,
    justificativa: movimento.justificativa,
    observacao: movimento.observacao,
    operacaoVinculadaId: movimento.operacaoVinculadaId,
    disponivelAnterior: movimento.disponivelAnterior,
    disponivelPosterior: movimento.disponivelPosterior,
    atorUsuarioId: movimento.atorUsuarioId,
    ocorridoEm: movimento.ocorridoEm,
    ...(movimento.produto ? { produto: movimento.produto } : {}),
  };
}

function saldoDoReplay(
  movimento: MovimentoEstoque,
): ResultadoMovimento['saldo'] {
  return {
    produtoId: movimento.produtoId,
    classificacao: movimento.classificacao,
    disponivel: movimento.disponivelPosterior,
    reservado: movimento.reservadoPosterior ?? null,
    emTransito: movimento.transitoPosterior ?? null,
    atualizadoEm: movimento.ocorridoEm,
  };
}

const ACOES: Record<MovimentoEstoqueTipo, string> = {
  ENTRADA: 'REGISTRAR_ENTRADA_ESTOQUE',
  SAIDA: 'REGISTRAR_SAIDA_ESTOQUE',
  AJUSTE: 'REGISTRAR_AJUSTE_ESTOQUE',
};

@Injectable()
export class EstoqueService {
  constructor(private readonly estoque: EstoqueRepository) {}

  listarSaldos(context: TenantAuthorizationContext, input: unknown) {
    const busca = parseBuscaSaldos(input);
    return this.estoque.transaction(context, (tx) => tx.listarSaldos(busca), busca.paraVenda);
  }

  consultarSaldo(context: TenantAuthorizationContext, produtoId: string) {
    idValido(produtoId, 'Produto');
    return this.estoque.transaction(context, (tx) =>
      tx.consultarSaldo(produtoId),
    );
  }

  listarMovimentos(context: TenantAuthorizationContext, input: unknown) {
    const busca = parseBuscaMovimentos(input);
    return this.estoque.transaction(context, (tx) =>
      tx.listarMovimentos(busca),
    );
  }

  /** Reutilizável pela #55 para verificar saldos na transação do chamador. */
  consultarSaldosNaTransacao(
    tx: EstoqueTransaction,
    context: TenantAuthorizationContext,
    produtoId: string,
  ) {
    escrita(context);
    idValido(produtoId, 'Produto');
    return tx.consultarSaldo(produtoId);
  }

  criarMovimento(context: TenantAuthorizationContext, input: unknown) {
    escrita(context);
    return this.estoque.transaction(context, (tx) =>
      this.registrarNaTransacao(tx, context, input),
    );
  }

  /** Reutilizável pela integração #55: participante e auditoria na transação do chamador. */
  async registrarNaTransacao(
    tx: EstoqueTransaction,
    context: TenantAuthorizationContext,
    input: unknown,
  ): Promise<ResultadoMovimento> {
    return this.registrarMovimentoNaTransacao(tx, context, input, null);
  }

  /** Somente o consumo de peça da OS chama este participante na própria transação da OS. */
  async registrarConsumoOsNaTransacao(
    tx: EstoqueTransaction,
    context: TenantAuthorizationContext,
    input: unknown,
    autorizadoPelaOs = false,
  ): Promise<ResultadoMovimento> {
    escrita(context);
    if (
      context.perfil !== 'ADMINISTRADOR' &&
      !(context.perfil === 'OPERACIONAL' && autorizadoPelaOs)
    )
      throw new ApplicationError(
        'AUTHORIZATION',
        'O uso de peças exige Administrador ou técnico atribuído à OS.',
      );
    return this.registrarMovimentoNaTransacao(tx, context, input, 'CONSUMO');
  }

  /** Somente a conferência D13 chama este participante na própria transação da OS. */
  async registrarDevolucaoOsNaTransacao(
    tx: EstoqueTransaction,
    context: TenantAuthorizationContext,
    input: unknown,
  ): Promise<ResultadoMovimento> {
    escrita(context);
    if (context.perfil !== 'ADMINISTRADOR')
      throw new ApplicationError(
        'AUTHORIZATION',
        'Conferência exige Administrador.',
      );
    return this.registrarMovimentoNaTransacao(tx, context, input, 'DEVOLUCAO');
  }

  async reporVendaNaTransacao(
    tx: EstoqueTransaction,
    context: FilialAuthorizationContext,
    input: unknown,
  ) {
    if (context.perfil !== 'ADMINISTRADOR')
      throw new ApplicationError('AUTHORIZATION', 'Reposição restrita.');
    return this.registrarMovimentoNaTransacao(tx, context, input, 'VENDA');
  }

  private async registrarMovimentoNaTransacao(
    tx: EstoqueTransaction,
    context: TenantAuthorizationContext,
    input: unknown,
    participante: 'CONSUMO' | 'DEVOLUCAO' | 'VENDA' | null,
  ): Promise<ResultadoMovimento> {
    escrita(context);
    const comando = normalizarComando(input);
    if (
      participante === 'CONSUMO' &&
      (comando.tipo !== 'SAIDA' ||
        comando.sentido !== 'REDUCAO' ||
        !comando.operacaoVinculadaId)
    )
      throw new ApplicationError('CONFLICT', 'Movimento de consumo inválido.');
    if (
      (participante === 'DEVOLUCAO' || participante === 'VENDA') &&
      (comando.tipo !== 'ENTRADA' ||
        comando.sentido !== 'AUMENTO' ||
        !comando.operacaoVinculadaId)
    )
      throw new ApplicationError(
        'CONFLICT',
        'Movimento de conferência inválido.',
      );
    const hashConteudo = hashDoComando(context.filialId, comando);

    await tx.bloquearChaveIdempotencia(comando.chaveIdempotencia);
    const existente = await tx.buscarMovimentoPorChave(
      comando.chaveIdempotencia,
    );
    if (participante === null) {
      if (
        comando.operacaoVinculadaId &&
        (await tx.referenciaDeVenda(comando.operacaoVinculadaId))
      )
        throw new ApplicationError(
          'CONFLICT',
          'Referência de venda reservada.',
        );
      if (
        comando.operacaoVinculadaId &&
        (await tx.referenciaDeOs(comando.operacaoVinculadaId))
      )
        throw new ApplicationError(
          'CONFLICT',
          'Devolução de OS exige conferência autorizada.',
        );
    }
    if (existente) {
      if (
        existente.hashConteudo !== hashConteudo ||
        existente.atorUsuarioId !== context.usuarioId
      )
        throw new ApplicationError(
          'CONFLICT',
          'Chave de idempotência reutilizada com conteúdo incompatível.',
        );
      return {
        movimento: publico(existente),
        saldo: saldoDoReplay(existente),
        repetido: true,
      };
    }

    await tx.validarProduto(comando.produtoId);
    validarSelecaoUnidades(
      await tx.unidades.consultarBase(comando.produtoId),
      comando.unidadesIds,
      comando.quantidade,
      comando.sentido === 'REDUCAO'
        ? { classificacao: comando.classificacao, localId: comando.localId }
        : null,
    );
    if (participante === null) {
      if (
        comando.sentido === 'AUMENTO' &&
        comando.unidadesIds?.length &&
        (await tx.unidades.possuiConsumoOsPendente(
          comando.produtoId,
          comando.unidadesIds,
        ))
      )
        throw new ApplicationError(
          'CONFLICT',
          'Unidade de OS exige conferência APTA.',
        );
    }
    if (comando.sentido === 'AUMENTO' && comando.unidadesIds)
      await tx.unidades.validarRetornoVenda(comando.unidadesIds);
    const reposicaoQuantitativa =
      participante === 'VENDA' && !comando.unidadesIds;
    if (!reposicaoQuantitativa) await tx.atualizarLocal(comando);
    const saldo = await tx.garantirSaldoParaAtualizacao(
      comando.produtoId,
      comando.classificacao,
    );
    const disponivelPosterior = calcularDisponivelPosterior(
      saldo.disponivel,
      comando,
    );
    if (disponivelPosterior < 0)
      throw new ApplicationError('CONFLICT', 'Saldo insuficiente.');
    if (disponivelPosterior + saldo.reservado > 2_147_483_647)
      throw new ApplicationError('VALIDATION', 'Quantidade inválida.');

    const saldoAplicado = reposicaoQuantitativa
      ? null
      : await tx.atualizarSaldo(
          comando.produtoId,
          comando.classificacao,
          disponivelPosterior,
        );
    const movimento = await tx.registrarMovimento({
      ...comando,
      ...(participante === 'VENDA'
        ? { inspecaoVendaId: comando.operacaoVinculadaId! }
        : {}),
      disponivelAnterior: saldo.disponivel,
      disponivelPosterior,
      hashConteudo,
    });
    const saldoAtualizado =
      saldoAplicado ??
      (await tx.garantirSaldoParaAtualizacao(
        comando.produtoId,
        comando.classificacao,
      ));
    if (comando.unidadesIds)
      await tx.unidades.posicionar(
        comando.produtoId,
        comando.unidadesIds,
        comando.sentido === 'AUMENTO' ? comando.classificacao : null,
        comando.sentido === 'AUMENTO' ? comando.localId : null,
      );
    await tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
      acao: ACOES[comando.tipo],
      entidade: 'MOVIMENTO_ESTOQUE',
      entidadeId: movimento.id,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: context.empresaId,
      filialId: context.filialId,
      antes: {
        disponivel: saldo.disponivel,
        reservado: saldo.reservado,
        emTransito: saldo.emTransito,
      },
      depois: {
        disponivel: saldoAtualizado.disponivel,
        reservado: saldoAtualizado.reservado,
        emTransito: saldoAtualizado.emTransito,
        produtoId: comando.produtoId,
        unidadesIds: comando.unidadesIds ?? [],
        localId: comando.localId,
        classificacao: comando.classificacao,
        tipo: comando.tipo,
        sentido: comando.sentido,
        quantidade: comando.quantidade,
        custoUnitario: comando.custoUnitario,
        origem: comando.origem,
        destino: comando.destino,
        operacaoVinculadaId: comando.operacaoVinculadaId,
      },
    });
    return {
      movimento: publico(movimento),
      saldo: saldoAtualizado,
      repetido: false,
    };
  }
}
