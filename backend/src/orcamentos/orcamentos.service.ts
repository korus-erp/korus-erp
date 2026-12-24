import {
  entradaConversao,
  conferirDistribuicao,
  entradaConferencia,
} from './conferencia.js';
import { buffer } from 'node:stream/consumers';
import { PublicacaoService } from '../white-label/publicacao.service.js';
import { pdfPublicado } from './pdf.js';
import { filtrosOrcamento } from './filtros.js';
import { comandoCancelamento, comandoRevisao } from './revisao.js';
import { comandoEmissao, formalizar, janelaValidade } from './emissao.js';
import {
  ApplicationError,
  SaldoPropostaInsuficienteError,
} from '../common/errors/application-error.js';
import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import {
  OrcamentosRepository,
  type OrcamentosTransaction,
  type Detalhe,
  type Resumo,
} from './orcamentos.repository.js';
import {
  inteiro,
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

// Uma edição salva pode ter adotado o catálogo. A oferta anterior continua
// disponível para comparação até a próxima emissão.
async function referenciasDePreco(
  tx: OrcamentosTransaction,
  detalhe: Detalhe,
  comercial?: number,
) {
  if (!comercial) return detalhe.itens;
  const original = await tx.propostaEmitida(detalhe.id, comercial);
  const porProduto = new Map(original.itens.map((i) => [i.produtoId, i]));
  return detalhe.itens.map((item) => {
    const oferta = porProduto.get(item.produtoId);
    return oferta ? { ...oferta, quantidade: item.quantidade } : item;
  });
}

function projetarSaldo(saldos: Map<string, number | null>, produtoId: string) {
  const saldoLivre = saldos.get(produtoId);
  return saldoLivre === undefined ? {} : { saldoLivre };
}

@Injectable()
export class OrcamentosService {
  constructor(
    private readonly repo: OrcamentosRepository,
    private readonly publicacao: PublicacaoService,
  ) {}

  conferir(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    return this.repo.transaction(ctx, async (tx) => {
      const acesso = await tx.autorizarConferencia();
      return this.avaliar(tx, id, entradaConferencia(input), acesso);
    });
  }

  private async avaliar(
    tx: OrcamentosTransaction,
    id: string,
    dados: ReturnType<typeof entradaConferencia>,
    acesso: { clientes: boolean },
  ) {
    const doc = await tx.documento(uuid(id), dados.comercialEsperada);
    if (!doc)
      throw new ApplicationError('NOT_FOUND', 'Emissão não encontrada.');
    if (doc.versaoAtual !== dados.versaoEsperada) conflito();
    const proposta = await tx.propostaEmitida(doc.id, doc.versaoComercial);
    const { clienteId } = proposta;
    const cliente =
      clienteId && acesso.clientes
        ? ((await tx.clientes([clienteId])).get(clienteId) ?? null)
        : null;
    const situacaoCliente = !clienteId
      ? 'SEM_VINCULO'
      : !acesso.clientes
        ? 'SEM_ACESSO'
        : cliente
          ? 'VINCULADO'
          : 'INDISPONIVEL';
    const { caixas, catalogo, locais } = await tx.opcoesConferencia(
      proposta.itens.map((i) => i.produtoId),
    );
    const impedimentos = new Set<string>();
    if (await tx.conversaoExistente(doc.id)) impedimentos.add('CONVERSAO');
    if (doc.estado !== 'EMITIDO') impedimentos.add(doc.estado);
    if (doc.revisaoAtiva) impedimentos.add('REVISAO');
    if (doc.frete !== '0.00') impedimentos.add('FRETE');
    if (
      !caixas.length ||
      (dados.caixaId && !caixas.some((c) => c.id === dados.caixaId))
    )
      impedimentos.add('CAIXA');
    const itens = proposta.itens.map(
      ({ produtoId, nome, quantidade, precoUnitario, total }) => {
        const produto = catalogo.find((p) => p.id === produtoId);
        if (!produto) impedimentos.add('PRODUTO');
        const opcoes = locais
          .filter((l) => l.produtoId === produtoId)
          .map(({ localId, descricao, disponivel, unidades }) => ({
            localId,
            descricao,
            unidades,
            disponivel:
              produto?.controle === 'UNIDADES'
                ? Math.min(disponivel, unidades.length)
                : disponivel,
          }));
        const disponivel = opcoes.reduce((s, l) => s + l.disponivel, 0);
        if (produto && disponivel < quantidade) impedimentos.add('SALDO');
        return {
          produtoId,
          nome,
          quantidade,
          precoUnitario,
          total,
          precoAtual: produto?.preco ?? null,
          divergente: !!produto && produto.preco !== precoUnitario,
          controle: produto?.controle ?? null,
          disponivel,
          locais: opcoes,
        };
      },
    );
    if (dados.distribuicao && !conferirDistribuicao(itens, dados.distribuicao))
      impedimentos.add('DISTRIBUICAO');
    return {
      numero: doc.numero,
      versaoAtual: doc.versaoAtual,
      versaoComercial: doc.versaoComercial,
      validadeAte: doc.validadeAte,
      frete: doc.frete,
      total: doc.total,
      situacaoCliente,
      cliente,
      itens,
      caixas,
      impedimentos: [...impedimentos],
      apta: !!dados.distribuicao && impedimentos.size === 0,
    };
  }

  private exigirDisponibilidade(
    proposta: Awaited<ReturnType<OrcamentosService['avaliar']>>,
    dados: ReturnType<typeof entradaConversao>,
  ) {
    if (proposta.apta) return;
    if (
      proposta.impedimentos.every((i) => i === 'SALDO' || i === 'DISTRIBUICAO')
    ) {
      for (const [indice, item] of proposta.itens.entries()) {
        if (item.disponivel < item.quantidade)
          throw new SaldoPropostaInsuficienteError(
            indice + 1,
            item.quantidade,
            item.disponivel,
          );
        for (const linha of dados.distribuicao) {
          if (linha.produtoId !== item.produtoId) continue;
          const local = item.locais.find((l) => l.localId === linha.localId);
          if (local && local.disponivel < linha.quantidade)
            throw new SaldoPropostaInsuficienteError(
              indice + 1,
              linha.quantidade,
              local.disponivel,
            );
        }
      }
    }
    conflito();
  }

  converter(
    ctx: FilialAuthorizationContext,
    orcamentoId: string,
    input: unknown,
  ) {
    return this.repo.transaction(
      ctx,
      async (tx) => {
        const vendas = await tx.vendas();
        const id = uuid(orcamentoId);
        const dados = entradaConversao(input);
        const { chave, hash } = await bloquearComando(
          tx,
          ctx.usuarioId,
          id,
          dados,
        );
        await tx.bloquear('orcamento:' + id);
        const acesso = await tx.autorizarConferencia();
        if ((await tx.recibo(chave)) || (await tx.reciboEmissao(chave)))
          conflito();
        const anterior = await tx.reciboConversao(chave);
        const estado = 'EM_ANDAMENTO' as const;
        if (anterior) {
          if (anterior.hash !== hash) conflito();
          return { vendaId: anterior.vendaId, estado };
        }
        const { distribuicao, caixaId, comercialEsperada } = dados;
        // Não bloquear estoque ou caixa por uma seleção externa ou já inválida.
        this.exigirDisponibilidade(
          await this.avaliar(tx, id, dados, acesso),
          dados,
        );
        await vendas.bloquearConversao(caixaId, distribuicao);
        const proposta = await this.avaliar(
          tx,
          id,
          dados,
          await tx.autorizarConferencia(),
        );
        this.exigirDisponibilidade(proposta, dados);
        const semAcesso =
          proposta.situacaoCliente === 'SEM_ACESSO' ||
          proposta.situacaoCliente === 'INDISPONIVEL';
        if (semAcesso !== dados.prosseguirSemCliente) conflito();
        const itens = new Map(proposta.itens.map((i) => [i.produtoId, i]));
        const linhas = distribuicao.map((l) => {
          const item = itens.get(l.produtoId);
          if (!item?.controle || !item.precoAtual) conflito();
          return {
            ...l,
            nome: item.nome,
            controle: item.controle,
            precoUnitario: item.precoUnitario,
            precoCatalogo: item.precoAtual,
          };
        });
        const abertura = await vendas.abrirProposta(
          caixaId,
          proposta.cliente?.id ?? null,
          proposta.validadeAte,
          linhas,
        );
        await tx.vincularConversao(
          id,
          comercialEsperada,
          chave,
          hash,
          abertura,
        );
        const { vendaId } = abertura;
        await tx.auditoria.append({
          ator: { tipo: 'USUARIO', usuarioId: ctx.usuarioId },
          acao: 'CONVERTER_ORCAMENTO',
          entidade: 'ORCAMENTO',
          entidadeId: id,
          resultado: 'SUCESSO',
          escopo: 'OPERACIONAL',
          empresaId: ctx.empresaId,
          filialId: ctx.filialId,
          antes: { estado: 'EMITIDO', versaoComercial: comercialEsperada },
          depois: {
            estado: 'EM_CONVERSAO',
            vendaId,
            caixaId,
            total: proposta.total,
            linhas: linhas.length,
            clienteVinculado: !!proposta.cliente,
            divergencia: proposta.itens.some((i) => i.divergente),
          },
        });
        return { vendaId, estado };
      },
      true,
    );
  }

  async pdf(ctx: TenantAuthorizationContext, id: string, comercial: string) {
    const d = await this.versao(ctx, id, comercial);
    const bytes = await pdfPublicado(d, async () => {
      const marca = await this.publicacao.consultar(ctx);
      if (!marca?.temLogo) return marca;
      const { midia, stream } = await this.publicacao.abrir(
        ctx,
        ctx.empresaId,
        'logo',
        marca.versao,
      );
      return {
        tema: marca.tema,
        logo: { bytes: await buffer(stream), mime: midia.mime },
      };
    });
    return { bytes, nome: d.numero + '-v' + d.versaoComercial + '.pdf' };
  }
  listar(
    ctx: TenantAuthorizationContext,
    query: unknown,
    pesquisaProtegida = false,
  ) {
    return this.repo.transaction(ctx, async (tx) => {
      const pagina = await tx.listar(
        filtrosOrcamento(
          pesquisaProtegida ? query : paginacao(query),
          ctx.scope === 'CONSOLIDATED',
        ),
      );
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
  versao(ctx: TenantAuthorizationContext, id: string, comercial: string) {
    return this.repo.transaction(ctx, async (tx) => {
      if (!/^[1-9]\d{0,9}$/.test(comercial))
        throw new ApplicationError('VALIDATION', 'Versão inválida.');
      const documento = await tx.documento(
        uuid(id),
        inteiro(Number(comercial)),
      );
      if (!documento)
        throw new ApplicationError('NOT_FOUND', 'Versão indisponível.');
      return documento;
    });
  }
  cancelar(ctx: FilialAuthorizationContext, alvo: string, input: unknown) {
    return this.repo.transaction(
      ctx,
      async (tx) => {
        const id = uuid(alvo);
        const dados = comandoCancelamento(input);
        const { chave, hash } = await bloquearComando(
          tx,
          ctx.usuarioId,
          id,
          dados,
        );
        await tx.bloquear('orcamento:' + id);
        const atual = await tx.consultar(id);
        if (await tx.conversaoExistente(id)) conflito();
        if (!atual.podeCancelar)
          throw new ApplicationError(
            'AUTHORIZATION',
            'Cancelamento não autorizado.',
          );
        if (
          (await tx.reciboEmissao(chave)) ||
          (await tx.reciboConversao(chave))
        )
          conflito();
        const repetido = await tx.recibo(chave);
        if (repetido) {
          if (repetido.hash !== hash) conflito();
          return { estado: 'CANCELADO', versao: repetido.versao };
        }
        const documento = await tx.documento(id);
        const estado = documento?.estado ?? atual.estado;
        // Emitir preserva a versão técnica da edição de origem.
        if (
          (estado !== 'RASCUNHO' && estado !== 'EMITIDO') ||
          atual.versao !== dados.versaoEsperada ||
          (documento?.versaoComercial ?? null) !== dados.comercialEsperada
        )
          conflito();
        const versao = atual.versao + 1;
        const { itens, frete, subtotal, total, observacoes, clienteId } = atual;
        await tx.salvar(id, versao, chave, hash, {
          itens,
          frete,
          subtotal,
          total,
          observacoes,
          clienteId,
          justificativaCancelamento: dados.justificativa,
        });
        const depois = { estado: 'CANCELADO', versao };
        await tx.auditoria.append({
          ator: { tipo: 'USUARIO', usuarioId: ctx.usuarioId },
          acao: 'CANCELAR_ORCAMENTO',
          entidade: 'ORCAMENTO',
          entidadeId: id,
          resultado: 'SUCESSO',
          escopo: 'OPERACIONAL',
          empresaId: ctx.empresaId,
          filialId: ctx.filialId,
          antes: {
            estado,
            versao: atual.versao,
            versaoComercial: dados.comercialEsperada,
          },
          depois,
        });
        return depois;
      },
      true,
    );
  }
  revisar(
    ctx: FilialAuthorizationContext,
    alvo: string,
    input: unknown,
    acao: 'INICIAR' | 'DESCARTAR',
  ) {
    return this.repo.transaction(
      ctx,
      async (tx) => {
        const id = uuid(alvo);
        const comando = comandoRevisao(input, acao);
        const { versaoEsperada, justificativaDescarte } = comando;
        const descartar = acao === 'DESCARTAR';
        const { chave, hash } = await bloquearComando(
          tx,
          ctx.usuarioId,
          id,
          comando,
        );
        if (
          (await tx.reciboEmissao(chave)) ||
          (await tx.reciboConversao(chave))
        )
          conflito();
        const repetido = await tx.recibo(chave);
        if (repetido) {
          if (repetido.hash !== hash) conflito();
          return { versao: repetido.versao };
        }
        await tx.bloquear('orcamento:' + id);
        const atual = await tx.consultar(id);
        const documento = await tx.documento(id);
        if (
          (await tx.conversaoExistente(id)) ||
          !documento ||
          documento.estado === 'CANCELADO' ||
          atual.versao !== versaoEsperada ||
          documento.revisaoAtiva !== descartar
        )
          conflito();
        const versao = versaoEsperada + 1;
        const proposta = await tx.propostaEmitida(
          id,
          documento.versaoComercial,
        );
        await tx.salvar(id, versao, chave, hash, {
          ...proposta,
          justificativaDescarte,
        });
        await tx.auditoria.append({
          ator: { tipo: 'USUARIO', usuarioId: ctx.usuarioId },
          acao: acao + '_REVISAO_ORCAMENTO',
          entidade: 'ORCAMENTO',
          entidadeId: id,
          resultado: 'SUCESSO',
          escopo: 'OPERACIONAL',
          empresaId: ctx.empresaId,
          filialId: ctx.filialId,
          antes: { versao: versaoEsperada, revisaoAtiva: descartar },
          depois: {
            versao,
            revisaoAtiva: !descartar,
            versaoComercial: documento.versaoComercial,
          },
        });
        return { versao };
      },
      true,
    );
  }
  consultar(ctx: TenantAuthorizationContext, id: string, revisao = false) {
    return this.repo.transaction(ctx, async (tx) => {
      const documento = await tx.documento(uuid(id));
      if (revisao && !documento?.revisaoAtiva)
        throw new ApplicationError('NOT_FOUND', 'Revisão indisponível.');
      if (documento && !revisao) return documento;
      const detalhe = await tx.consultar(uuid(id));
      if (ctx.scope === 'CONSOLIDATED' || detalhe.estado === 'CANCELADO')
        return { ...(await publico(tx, detalhe)), podeCancelar: false };
      const catalogo = await tx.catalogo(detalhe.itens.map((i) => i.produtoId));
      const vigentes = new Map(catalogo.map((p) => [p.produtoId, p]));
      const saldos = await tx.saldosLivres([...vigentes.keys()]);
      const resposta = await publico(tx, detalhe);
      const referencias = await referenciasDePreco(
        tx,
        detalhe,
        documento?.versaoComercial,
      );
      const agora = new Date();
      return {
        ...resposta,
        ...(revisao ? { revisaoAtiva: true, podeCancelar: false } : {}),
        janelaValidade: janelaValidade(agora),
        itens: resposta.itens.map((item) => ({
          ...item,
          catalogoVigente: vigentes.has(item.produtoId),
          ...projetarSaldo(saldos, item.produtoId),
        })),
        conferenciaPrecos: {
          podeAutorizarExcecao: ctx.perfil === 'ADMINISTRADOR',
          itens: referencias.map((item) => ({
            produtoId: item.produtoId,
            ...conferirPreco(item, vigentes.get(item.produtoId), agora),
            ...(item.autorizadoAte
              ? { precoDaProposta: true, precoAnterior: item.precoUnitario }
              : {}),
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
        if ((await tx.recibo(chave)) || (await tx.reciboConversao(chave)))
          conflito();
        const recibo = await tx.reciboEmissao(chave);
        if (recibo) {
          if (recibo.hash !== hash || recibo.orcamentoId !== id) conflito();
          return (await tx.documento(id, recibo.comercial))!;
        }
        await tx.bloquear('orcamento:' + id);
        const anterior = await tx.consultar(id);
        const vigente = await tx.documento(id);
        if (
          anterior.estado === 'CANCELADO' ||
          anterior.versao !== dados.versaoEsperada ||
          (vigente && !vigente.revisaoAtiva)
        )
          conflito();
        const comercial = (vigente?.versaoComercial ?? 0) + 1;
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
        const itens = await referenciasDePreco(
          tx,
          anterior,
          vigente?.versaoComercial,
        );
        if (!anterior.vendedor) conflito();
        const { excecoes, ...proposta } = formalizar(
          { ...anterior, itens },
          dados,
          catalogo,
          new Date(),
          ctx.perfil === 'ADMINISTRADOR',
        );
        await tx.emitir(id, anterior.versao, comercial, chave, hash, {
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
          antes: {
            versao: anterior.versao,
            estado: vigente?.estado ?? 'RASCUNHO',
            ...(vigente ? { versaoComercial: vigente.versaoComercial } : {}),
          },
          depois: {
            versaoComercial: comercial,
            estado: 'EMITIDO',
            validade: dados.validade,
            total: proposta.total,
            ...(excecoes.length ? { excecoesPreco: excecoes } : {}),
          },
        });
        return (await tx.documento(id, comercial))!;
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
        if (
          (await tx.reciboEmissao(chave)) ||
          (await tx.reciboConversao(chave))
        )
          conflito();
        const repetido = await tx.recibo(chave);
        if (repetido) {
          if (repetido.hash !== hash) conflito();
          return publico(
            tx,
            await tx.consultar(repetido.orcamentoId, repetido.versao),
          );
        }
        if (id) await tx.bloquear('orcamento:' + id);
        const vigente = id ? await tx.documento(id) : null;
        if (vigente && !vigente.revisaoAtiva) conflito();
        const anterior = id ? await tx.consultar(id) : null;
        if (
          anterior &&
          (anterior.estado === 'CANCELADO' ||
            anterior.versao !== dados.versaoEsperada)
        )
          conflito();
        const catalogo = await tx.catalogo(
          dados.itens.map((l) => l.produtoId),
          true,
        );
        const { excecoes, ...proposta } = calcular(
          dados,
          catalogo,
          anterior
            ? await referenciasDePreco(tx, anterior, vigente?.versaoComercial)
            : undefined,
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
