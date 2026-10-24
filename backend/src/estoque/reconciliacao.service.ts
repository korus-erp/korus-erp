import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { uuid } from '../locais/local.js';
import {
  ReconciliacaoRepository,
  type ResultadoReconciliacao,
} from './reconciliacao.repository.js';
import {
  comandoReconciliacao,
  hashReconciliacao,
  planejarMovimentosReconciliacao,
} from './reconciliacao.js';

@Injectable()
export class ReconciliacaoService {
  constructor(private readonly repository: ReconciliacaoRepository) {}
  diagnosticar(context: TenantAuthorizationContext, produtoId: string) {
    produtoId = uuid(produtoId);
    return this.repository.transaction(context, (tx) =>
      tx.diagnosticar(produtoId),
    );
  }
  confirmar(
    context: TenantAuthorizationContext,
    produtoId: string,
    input: unknown,
  ) {
    if (
      context.scope !== 'FILIAL' ||
      context.access !== 'READ_WRITE' ||
      context.perfil !== 'ADMINISTRADOR'
    )
      throw new ApplicationError(
        'AUTHORIZATION',
        'Somente administrador na filial ativa confirma a conferência.',
      );
    produtoId = uuid(produtoId);
    const comando = comandoReconciliacao(input);
    const hash = hashReconciliacao({
      filialId: context.filialId,
      produtoId,
      comando,
    });
    return this.repository.transaction(context, async (tx) => {
      await tx.bloquearChave(comando.chaveIdempotencia);
      const existente = await tx.buscarRepeticao(comando.chaveIdempotencia);
      if (existente) {
        if (existente.hash !== hash || existente.ator !== context.usuarioId)
          throw new ApplicationError('CONFLICT', 'Chave já utilizada.');
        return { resultado: existente.resultado, repetido: true };
      }
      const antes = await tx.diagnosticar(produtoId);
      if (antes.base !== comando.base)
        throw new ApplicationError(
          'CONFLICT',
          'Conferência desatualizada. Revise os dados.',
        );
      const ativos = antes.locais
        .filter((l) => l.ativo)
        .map((l) => l.id)
        .sort();
      if (
        JSON.stringify(ativos) !==
        JSON.stringify(comando.locais.map((l) => l.localId))
      )
        throw new ApplicationError(
          'CONFLICT',
          'Confira todos os locais ativos.',
        );
      const esperadas = antes.unidades
        .filter((u) => u.classificacao !== 'PROPRIO_TERCEIRO')
        .map((u) => u.id)
        .sort();
      const informadas = [
        ...comando.naoEncontradas,
        ...comando.locais.flatMap((l) => l.unidadesIds),
      ].sort();
      if (JSON.stringify(esperadas) !== JSON.stringify(informadas))
        throw new ApplicationError(
          'CONFLICT',
          'Identifique explicitamente as unidades encontradas e não encontradas.',
        );
      const resultado: ResultadoReconciliacao = {
        id: randomUUID(),
        produtoId,
        anterior: antes.saldo,
        posterior: comando.locais.reduce((total, l) => total + l.contagem, 0),
        diferenca: 0,
        locais: [],
        incluidas: [],
        naoEncontradas: comando.naoEncontradas,
        movimentosIds: [],
      };
      resultado.diferenca = resultado.posterior - resultado.anterior;
      for (const local of comando.locais) {
        const ids = [...local.unidadesIds];
        for (const nova of local.novas) {
          const id = await tx.criarUnidade(produtoId, nova.imeis);
          ids.push(id);
          resultado.incluidas.push(id);
        }
        await tx.posicionar(produtoId, ids, local.localId);
        resultado.locais.push({
          localId: local.localId,
          anterior: antes.locais.find((l) => l.id === local.localId)!
            .quantidade,
          posterior: local.contagem,
          unidadesIds: ids.sort(),
        });
      }
      await tx.posicionar(produtoId, comando.naoEncontradas, null);
      const plano = planejarMovimentosReconciliacao(
        resultado.anterior,
        resultado.posterior,
        resultado.locais,
      );
      resultado.movimentosIds = await tx.ajustarLoja(
        produtoId,
        resultado.anterior,
        resultado.posterior,
        resultado.locais,
        comando.justificativa,
        plano,
        resultado.id,
      );
      await tx.registrar(produtoId, comando, hash, resultado);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CONFIRMAR_RECONCILIACAO',
        entidade: 'RECONCILIACAO_ESTOQUE',
        entidadeId: resultado.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: context.filialId,
        antes: {
          saldo: antes.saldo,
          unidades: antes.unidades,
          locais: antes.locais,
        },
        depois: { ...resultado, justificativa: comando.justificativa },
      });
      return { resultado, repetido: false };
    });
  }
}
