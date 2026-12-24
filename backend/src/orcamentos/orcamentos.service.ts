import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import {
  OrcamentosRepository,
  type OrcamentosTransaction,
  type Detalhe,
  type Resumo,
} from './orcamentos.repository.js';
import {
  calcular,
  comando,
  conflito,
  paginacao,
  pesquisa,
  uuid,
} from './rascunho.js';

async function projetarClientes<T extends Resumo>(
  tx: OrcamentosTransaction,
  registros: T[],
) {
  const clientes = await tx.clientes(
    registros.flatMap((r) => (r.clienteId ? [r.clienteId] : [])),
  );
  return registros.map(({ clienteId, ...registro }) => ({
    ...registro,
    clienteVinculado: clienteId !== null,
    cliente: clienteId ? (clientes.get(clienteId) ?? null) : null,
  }));
}

async function publico(tx: OrcamentosTransaction, d: Detalhe) {
  const [detalhe] = await projetarClientes(tx, [d]);
  return {
    ...detalhe,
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

function projetarSaldo(saldos: Map<string, number | null>, produtoId: string) {
  const saldoLivre = saldos.get(produtoId);
  return saldoLivre === undefined ? {} : { saldoLivre };
}

@Injectable()
export class OrcamentosService {
  constructor(private readonly repo: OrcamentosRepository) {}
  listar(ctx: FilialAuthorizationContext, query: unknown) {
    return this.repo.transaction(ctx, async (tx) => {
      const pagina = await tx.listar(paginacao(query));
      return { ...pagina, itens: await projetarClientes(tx, pagina.itens) };
    });
  }
  produtos(ctx: FilialAuthorizationContext, input: unknown) {
    return this.repo.transaction(ctx, async (tx) => {
      const pagina = await tx.produtos(pesquisa(input));
      const saldos = await tx.saldosLivres(
        pagina.itens.map((p) => p.produtoId),
      );
      return {
        ...pagina,
        itens: pagina.itens.map((p) => ({
          ...p,
          ...projetarSaldo(saldos, p.produtoId),
        })),
      };
    });
  }
  consultar(ctx: FilialAuthorizationContext, id: string) {
    return this.repo.transaction(ctx, async (tx) => {
      const detalhe = await publico(tx, await tx.consultar(uuid(id)));
      const ids = detalhe.itens.map((i) => i.produtoId);
      const vigentes = new Set(
        (await tx.catalogo(ids)).map((p) => p.produtoId),
      );
      const saldos = await tx.saldosLivres([...vigentes]);
      return {
        ...detalhe,
        itens: detalhe.itens.map((i) => ({
          ...i,
          catalogoVigente: vigentes.has(i.produtoId),
          ...projetarSaldo(saldos, i.produtoId),
        })),
      };
    });
  }
  salvar(ctx: FilialAuthorizationContext, input: unknown, alvo?: string) {
    return this.repo.transaction(
      ctx,
      async (tx) => {
        const id = alvo === undefined ? undefined : uuid(alvo);
        const dados = comando(input, !!id);
        if (dados.clienteId) await tx.validarCliente(dados.clienteId);
        const chave = dados.chaveIdempotencia;
        const hash = createHash('sha256')
          .update(JSON.stringify({ id, dados }))
          .digest('hex');
        await tx.bloquear('comando:' + ctx.usuarioId + ':' + chave);
        const repetido = await tx.recibo(chave);
        if (repetido) {
          if (repetido.hash !== hash) conflito();
          return publico(
            tx,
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
        const clienteId =
          dados.clienteId === undefined
            ? (anterior?.clienteId ?? null)
            : dados.clienteId;
        const orcamentoId = await tx.salvar(id, versao, chave, hash, {
          ...proposta,
          clienteId,
        });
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
            ? {
                versao: anterior.versao,
                produtos: anterior.itens.length,
                clienteId: anterior.clienteId,
              }
            : null,
          depois: { versao, produtos: proposta.itens.length, clienteId },
        });
        return publico(tx, await tx.consultar(orcamentoId, versao));
      },
      true,
    );
  }
}
