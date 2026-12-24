import { comandoEmissao, formalizar, janelaValidade } from './emissao.js';
import { ApplicationError } from '../common/errors/application-error.js';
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
import { conferirPreco } from './precos.js';

async function bloquearComando(
  tx: OrcamentosTransaction,
  usuarioId: string,
  id: string | undefined,
  dados: { chaveIdempotencia: string },
) {
  const chave = dados.chaveIdempotencia;
  const hash = createHash('sha256')
    .update(JSON.stringify({ id, dados }))
    .digest('hex');
  await tx.bloquear('comando:' + usuarioId + ':' + chave);
  return { chave, hash };
}

async function projetarClientes<T extends Resumo>(
  tx: OrcamentosTransaction,
  registros: T[],
) {
  const clientes = await tx.clientes(
    registros.flatMap((r) => (r.clienteId ? [r.clienteId] : [])),
  );
  return registros.map(({ clienteId, historico, ...registro }) => ({
    ...registro,
    clienteVinculado:
      historico !== undefined ? !!historico : clienteId !== null,
    cliente:
      historico !== undefined
        ? historico
        : clienteId
          ? (clientes.get(clienteId) ?? null)
          : null,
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
      const documento = await tx.documento(uuid(id));
      if (documento) return documento;
      const detalhe = await tx.consultar(uuid(id));
      const catalogo = await tx.catalogo(detalhe.itens.map((i) => i.produtoId));
      const vigentes = new Map(catalogo.map((p) => [p.produtoId, p]));
      const saldos = await tx.saldosLivres([...vigentes.keys()]);
      const resposta = await publico(tx, detalhe);
      const agora = new Date();
      return {
        ...resposta,
        janelaValidade: janelaValidade(agora),
        itens: resposta.itens.map((item) => ({
          ...item,
          catalogoVigente: vigentes.has(item.produtoId),
          ...projetarSaldo(saldos, item.produtoId),
        })),
        conferenciaPrecos: {
          podeAutorizarExcecao: ctx.perfil === 'ADMINISTRADOR',
          itens: detalhe.itens.map((item) => ({
            produtoId: item.produtoId,
            ...conferirPreco(item, vigentes.get(item.produtoId), agora),
          })),
        },
      };
    });
  }
  emitir(ctx: FilialAuthorizationContext, alvo: string, input: unknown) {
    return this.repo.transaction(
      ctx,
      async (tx) => {
        const id = uuid(alvo);
        const dados = comandoEmissao(input);
        const { chave, hash } = await bloquearComando(
          tx,
          ctx.usuarioId,
          id,
          dados,
        );
        if (await tx.recibo(chave)) conflito();
        const recibo = await tx.reciboEmissao(chave);
        if (recibo) {
          if (recibo.hash !== hash || recibo.orcamentoId !== id) conflito();
          return (await tx.documento(id, recibo.comercial))!;
        }
        await tx.bloquear('orcamento:' + id);
        const anterior = await tx.consultar(id);
        if (
          anterior.versao !== dados.versaoEsperada ||
          (await tx.documento(id))
        )
          conflito();
        const catalogo = await tx.catalogo(
          anterior.itens.map((i) => i.produtoId),
          true,
        );
        const clienteId = anterior.clienteId;
        if (clienteId) await tx.validarCliente(clienteId);
        const cliente = clienteId
          ? (await tx.clientes([clienteId])).get(clienteId)
          : null;
        if (clienteId && !cliente)
          throw new ApplicationError('NOT_FOUND', 'Cliente indisponível.');
        const emissor = await tx.emissor();
        if (!anterior.vendedor) conflito();
        const { excecoes, ...proposta } = formalizar(
          anterior,
          dados,
          catalogo,
          new Date(),
          ctx.perfil === 'ADMINISTRADOR',
        );
        await tx.emitir(id, anterior.versao, chave, hash, {
          ...emissor,
          ...proposta,
          vendedor: anterior.vendedor,
          clienteNome: cliente?.nome ?? null,
          documentoMascarado: cliente?.documento ?? null,
        });
        await tx.auditoria.append({
          ator: { tipo: 'USUARIO', usuarioId: ctx.usuarioId },
          acao: 'EMITIR_ORCAMENTO',
          entidade: 'ORCAMENTO',
          entidadeId: id,
          resultado: 'SUCESSO',
          escopo: 'OPERACIONAL',
          empresaId: ctx.empresaId,
          filialId: ctx.filialId,
          antes: { versao: anterior.versao, estado: 'RASCUNHO' },
          depois: {
            versaoComercial: 1,
            estado: 'EMITIDO',
            validade: dados.validade,
            total: proposta.total,
            ...(excecoes.length ? { excecoesPreco: excecoes } : {}),
          },
        });
        return (await tx.documento(id, 1))!;
      },
      true,
    );
  }
  salvar(ctx: FilialAuthorizationContext, input: unknown, alvo?: string) {
    return this.repo.transaction(
      ctx,
      async (tx) => {
        const id = alvo === undefined ? undefined : uuid(alvo);
        const dados = comando(input, !!id);
        if (dados.clienteId) await tx.validarCliente(dados.clienteId);
        const { chave, hash } = await bloquearComando(
          tx,
          ctx.usuarioId,
          id,
          dados,
        );
        if (await tx.reciboEmissao(chave)) conflito();
        const repetido = await tx.recibo(chave);
        if (repetido) {
          if (repetido.hash !== hash) conflito();
          return publico(
            tx,
            await tx.consultar(repetido.orcamentoId, repetido.versao),
          );
        }
        if (id) await tx.bloquear('orcamento:' + id);
        if (id && (await tx.documento(id))) conflito();
        const anterior = id ? await tx.consultar(id) : null;
        if (anterior && anterior.versao !== dados.versaoEsperada) conflito();
        const catalogo = await tx.catalogo(
          dados.itens.map((l) => l.produtoId),
          true,
        );
        const { excecoes, ...proposta } = calcular(
          dados,
          catalogo,
          anterior?.itens,
          {
            etapa: 'RASCUNHO',
            agora: new Date(),
            administrador: ctx.perfil === 'ADMINISTRADOR',
          },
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
          depois: {
            versao,
            produtos: proposta.itens.length,
            clienteId,
            ...(excecoes.length ? { excecoesPreco: excecoes } : {}),
          },
        });
        return publico(tx, await tx.consultar(orcamentoId, versao));
      },
      true,
    );
  }
}
