import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import { OrcamentosRepository, type Detalhe } from './orcamentos.repository.js';
import {
  calcular,
  comando,
  conflito,
  paginacao,
  pesquisa,
  uuid,
} from './rascunho.js';

function publico(d: Detalhe) {
  return {
    ...d,
    itens: d.itens.map(
      ({ produtoId, nome, precoUnitario, quantidade, total }) => ({
        produtoId,
        nome,
        precoUnitario,
        quantidade,
        total,
      }),
    ),
  };
}

@Injectable()
export class OrcamentosService {
  constructor(private readonly repo: OrcamentosRepository) {}
  listar(ctx: FilialAuthorizationContext, query: unknown) {
    return this.repo.transaction(ctx, (tx) => tx.listar(paginacao(query)));
  }
  produtos(ctx: FilialAuthorizationContext, input: unknown) {
    return this.repo.transaction(ctx, (tx) => tx.produtos(pesquisa(input)));
  }
  consultar(ctx: FilialAuthorizationContext, id: string) {
    return this.repo.transaction(ctx, async (tx) =>
      publico(await tx.consultar(uuid(id))),
    );
  }
  salvar(ctx: FilialAuthorizationContext, input: unknown, alvo?: string) {
    return this.repo.transaction(
      ctx,
      async (tx) => {
        const id = alvo === undefined ? undefined : uuid(alvo);
        const dados = comando(input, !!id);
        const chave = dados.chaveIdempotencia;
        const hash = createHash('sha256')
          .update(JSON.stringify({ id, dados }))
          .digest('hex');
        await tx.bloquear('comando:' + ctx.usuarioId + ':' + chave);
        const repetido = await tx.recibo(chave);
        if (repetido) {
          if (repetido.hash !== hash) conflito();
          return publico(
            await tx.consultar(repetido.orcamentoId, repetido.versao),
          );
        }
        if (id) await tx.bloquear('orcamento:' + id);
        const anterior = id ? await tx.consultar(id) : null;
        if (anterior && anterior.versao !== dados.versaoEsperada) conflito();
        const novos = dados.itens
          .map((l) => l.produtoId)
          .filter((p) => !anterior?.itens.some((i) => i.produtoId === p));
        const proposta = calcular(
          dados,
          await tx.catalogo(novos),
          anterior?.itens,
        );
        const versao = (anterior?.versao ?? 0) + 1;
        const orcamentoId = await tx.salvar(id, versao, chave, hash, proposta);
        await tx.auditoria.append({
          ator: { tipo: 'USUARIO', usuarioId: ctx.usuarioId },
          acao: id ? 'EDITAR_ORCAMENTO' : 'CRIAR_ORCAMENTO',
          entidade: 'ORCAMENTO',
          entidadeId: orcamentoId,
          resultado: 'SUCESSO',
          escopo: 'OPERACIONAL',
          empresaId: ctx.empresaId,
          filialId: ctx.filialId,
          antes: anterior
            ? { versao: anterior.versao, produtos: anterior.itens.length }
            : null,
          depois: { versao, produtos: proposta.itens.length },
        });
        return publico(await tx.consultar(orcamentoId, versao));
      },
      true,
    );
  }
}
