import { ApplicationError } from '../common/errors/application-error.js';
import type { Prisma } from '../generated/prisma/client.js';
import { validarSelecaoUnidades } from './composicao-unidades.js';
import type { PrismaEstoqueTransaction } from './prisma-estoque.repository.js';

type Escopo = { empresaId: string; filialId: string };
type ItemReservado = {
  id: string;
  vendaId: string;
  produtoId: string;
  localId: string;
  quantidade: number;
  unidadesIds?: string[];
};

export function exigirVigencia(prazo: Date | null, agora: Date) {
  if (prazo && prazo <= agora)
    throw new ApplicationError('CONFLICT', 'Prazo da venda vencido.');
}

// O coordenador mantém a venda bloqueada durante toda a operação.
export class PrismaReservasVenda {
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly escopo: Escopo,
    private readonly estoque: PrismaEstoqueTransaction,
  ) {}

  async agora() {
    const [row] = await this.tx.$queryRaw<
      { agora: Date }[]
    >`SELECT date_trunc('milliseconds',clock_timestamp()) AS agora`;
    return row.agora;
  }

  async produto(produtoId: string) {
    await this.estoque.validarProduto(produtoId);
    return this.tx.produto.findFirstOrThrow({
      where: { ...this.escopo, id: produtoId },
      select: { nome: true, controleEstoque: true, precoVenda: true },
    });
  }

  async bloquearSelecao(
    linhas: { produtoId: string; localId: string; unidades: string[] }[],
  ) {
    const produtos = linhas.map((l) => l.produtoId);
    const unidades = linhas.flatMap((l) => l.unidades);
    const { empresaId, filialId } = this.escopo;
    // A conclusão também bloqueia os produtos em ordem antes do caixa.
    await this.tx
      .$queryRaw`SELECT id FROM public.produtos WHERE empresa_id=${empresaId}::uuid
      AND filial_id=${filialId}::uuid AND id=ANY(${produtos}::uuid[]) ORDER BY id FOR UPDATE`;
    for (const { produtoId, localId } of [...linhas].sort((a, b) =>
      a.localId.localeCompare(b.localId),
    )) {
      await this.bloquearLocal(produtoId, localId);
    }
    await this.tx
      .$queryRaw`SELECT produto_id FROM public.saldos_estoque WHERE empresa_id=${empresaId}::uuid
      AND filial_id=${filialId}::uuid AND classificacao='PROPRIO_LOJA'
      AND produto_id=ANY(${produtos}::uuid[]) ORDER BY produto_id FOR UPDATE`;
    if (unidades.length)
      await this.tx.$queryRaw`SELECT id FROM public.unidades_fisicas
      WHERE empresa_id=${empresaId}::uuid AND filial_id=${filialId}::uuid AND id=ANY(${unidades}::uuid[]) ORDER BY id FOR UPDATE`;
  }

  private async bloquearLocal(produtoId: string, localId: string) {
    const { empresaId, filialId } = this.escopo;
    await this.tx
      .$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${empresaId}),hashtext(${'local:' + localId}))) AS trava`;
    const [local] = await this.tx.$queryRaw<{ quantidade: number }[]>`
      SELECT s.quantidade FROM public.saldos_locais s JOIN public.locais_estoque l ON l.id=s.local_id
      WHERE s.empresa_id=${empresaId}::uuid AND s.filial_id=${filialId}::uuid
        AND s.produto_id=${produtoId}::uuid AND s.local_id=${localId}::uuid AND l.ativo
      FOR UPDATE OF s`;
    if (!local)
      throw new ApplicationError('CONFLICT', 'Local sem estoque elegível.');
    return local.quantidade;
  }

  async ajustar(
    item: ItemReservado,
    prazoInicial: Date | null,
    obterMinutos: () => Promise<number>,
  ) {
    const {
      id: itemId,
      produtoId,
      localId,
      vendaId,
      quantidade,
      unidadesIds,
    } = item;
    const fisico = await this.bloquearLocal(produtoId, localId);
    const saldo = await this.estoque.garantirSaldoParaAtualizacao(
      produtoId,
      'PROPRIO_LOJA',
    );
    const base = await this.estoque.unidades.consultarBase(produtoId);
    if (quantidade > 0)
      validarSelecaoUnidades(
        base,
        unidadesIds,
        quantidade,
        { classificacao: 'PROPRIO_LOJA', localId },
        itemId,
      );
    const where = {
      ...this.escopo,
      produtoId,
      localId,
      estado: 'ATIVA' as const,
    };
    const ativas = await this.tx.reservaVenda.findMany({
      where: { ...where, itemId, vendaId },
      orderBy: [{ criadaEm: 'desc' }, { id: 'asc' }],
    });
    const atual = ativas.reduce((n, r) => n + r.quantidade, 0);
    const delta = quantidade - atual;
    const total = await this.tx.reservaVenda.aggregate({
      where,
      _sum: { quantidade: true },
    });
    if (
      delta > saldo.disponivel ||
      delta > fisico - (total._sum.quantidade ?? 0)
    )
      throw new ApplicationError('CONFLICT', 'Saldo livre insuficiente.');
    const minutos = prazoInicial ? 0 : await obterMinutos();
    const agora = await this.agora();
    const prazo = prazoInicial ?? new Date(agora.getTime() + minutos * 60000);
    exigirVigencia(prazo, agora);
    let reduzir = Math.max(0, -delta);
    const selecionadas = new Set(unidadesIds);
    const vinculo = {
      ...this.escopo,
      produtoId,
      localId,
      itemId,
      vendaId,
      expiraEm: prazo,
    };
    for (const reserva of ativas) {
      if (reserva.unidadeId && selecionadas.delete(reserva.unidadeId)) continue;
      const retirar = reserva.unidadeId
        ? 1
        : Math.min(reduzir, reserva.quantidade);
      if (!retirar) continue;
      if (retirar === reserva.quantidade) {
        await this.tx.reservaVenda.update({
          where: { id: reserva.id, estado: 'ATIVA' },
          data: { estado: 'LIBERADA', resolvidaEm: agora },
        });
      } else {
        await this.tx.reservaVenda.update({
          where: { id: reserva.id, estado: 'ATIVA' },
          data: { quantidade: { decrement: retirar } },
        });
        await this.tx.reservaVenda.create({
          data: {
            ...vinculo,
            origemId: reserva.id,
            criadaEm: reserva.criadaEm,
            quantidade: retirar,
            estado: 'LIBERADA',
            resolvidaEm: agora,
          },
        });
      }
      reduzir -= retirar;
    }
    if (selecionadas.size) {
      const novas = Array.from(selecionadas, (unidadeId) => ({
        ...vinculo,
        unidadeId,
        quantidade: 1,
      }));
      await this.tx.itemVendaUnidade.createMany({
        data: novas.map(({ unidadeId }) => ({
          ...this.escopo,
          produtoId,
          itemId,
          unidadeId,
        })),
        skipDuplicates: true,
      });
      await this.tx.reservaVenda.createMany({ data: novas });
    } else if (base.controle === 'QUANTIDADE' && delta > 0) {
      await this.tx.reservaVenda.create({
        data: { ...vinculo, quantidade: delta },
      });
    }
    return prazo;
  }

  async liberarVenda(vendaId: string, prazo: Date | null) {
    const where = { ...this.escopo, vendaId, estado: 'ATIVA' as const };
    const produtos = await this.tx.reservaVenda.findMany({
      where,
      select: { produtoId: true },
      distinct: ['produtoId'],
      orderBy: { produtoId: 'asc' },
    });
    for (const { produtoId } of produtos)
      await this.estoque.validarProduto(produtoId);
    for (const { produtoId } of produtos)
      await this.estoque.garantirSaldoParaAtualizacao(
        produtoId,
        'PROPRIO_LOJA',
      );
    const agora = await this.agora();
    exigirVigencia(prazo, agora);
    return (
      await this.tx.reservaVenda.updateMany({
        where,
        data: { estado: 'LIBERADA', resolvidaEm: agora },
      })
    ).count;
  }

  // MVP-18 mantém estes locks e revalida o relógio após bloquear o caixa.
  async prepararConsumo(vendaId: string, versao: number) {
    const { empresaId, filialId } = this.escopo;
    const [venda] = await this.tx.$queryRaw<{ prazo: Date | null }[]>`
      SELECT expira_em AS prazo FROM public.vendas WHERE id=${vendaId}::uuid AND empresa_id=${empresaId}::uuid
      AND filial_id=${filialId}::uuid AND versao=${versao} AND estado='EM_ANDAMENTO' FOR UPDATE`;
    if (!venda?.prazo)
      throw new ApplicationError('CONFLICT', 'Venda sem reserva vigente.');
    const itens = await this.tx.itemVenda.findMany({
      where: { ...this.escopo, vendaId, removidoEm: null },
      orderBy: [{ produtoId: 'asc' }, { localId: 'asc' }, { id: 'asc' }],
      include: { reservas: { where: { estado: 'ATIVA' } } },
    });
    if (!itens.length)
      throw new ApplicationError('CONFLICT', 'Carrinho vazio.');
    const produtos = new Set(itens.map((i) => i.produtoId));
    for (const produto of produtos) await this.estoque.validarProduto(produto);
    const locais = new Set<string>();
    for (const { produtoId, localId } of [...itens].sort((a, b) =>
      a.localId.localeCompare(b.localId),
    )) {
      const chave = produtoId + ':' + localId;
      if (locais.has(chave)) continue;
      locais.add(chave);
      const fisico = await this.bloquearLocal(produtoId, localId);
      const reservas = await this.tx.reservaVenda.aggregate({
        where: { ...this.escopo, produtoId, localId, estado: 'ATIVA' },
        _sum: { quantidade: true },
      });
      if (fisico < (reservas._sum.quantidade ?? 0))
        throw new ApplicationError('CONFLICT', 'Estoque local insuficiente.');
    }
    const disponiveis = new Map<string, number>();
    for (const produtoId of produtos) {
      const saldo = await this.estoque.garantirSaldoParaAtualizacao(
        produtoId,
        'PROPRIO_LOJA',
      );
      const reservas = await this.tx.reservaVenda.aggregate({
        where: { ...this.escopo, produtoId, estado: 'ATIVA' },
        _sum: { quantidade: true },
      });
      const fisico = await this.tx.saldoLocal.aggregate({
        where: { ...this.escopo, produtoId },
        _sum: { quantidade: true },
      });
      if (
        saldo.reservado !== reservas._sum.quantidade ||
        saldo.reservado + saldo.disponivel !== fisico._sum.quantidade
      )
        throw new ApplicationError('CONFLICT', 'Saldo reservado incompatível.');
      disponiveis.set(produtoId, saldo.disponivel);
    }
    const reservas = itens.flatMap((i) => i.reservas);
    const ids = reservas.flatMap((r) => (r.unidadeId ? [r.unidadeId] : []));
    if (ids.length)
      await this.tx.$queryRaw`SELECT id FROM public.unidades_fisicas
      WHERE empresa_id=${empresaId}::uuid AND filial_id=${filialId}::uuid AND id=ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
    const bloqueadas = await this.tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM public.reservas_venda
      WHERE venda_id=${vendaId}::uuid AND estado='ATIVA' ORDER BY id FOR UPDATE`;
    const ativas = new Set(bloqueadas.map((r) => r.id));
    if (
      ativas.size !== reservas.length ||
      reservas.some((r) => !ativas.has(r.id))
    )
      throw new ApplicationError('CONFLICT', 'Reservas alteradas.');
    for (const produto of produtos) {
      const base = await this.estoque.unidades.consultarBase(produto);
      for (const item of itens.filter((i) => i.produtoId === produto)) {
        if (
          base.controle !== item.controleEstoque ||
          item.reservas.reduce((total, r) => total + r.quantidade, 0) !==
            item.quantidade ||
          item.reservas.some(
            (r) =>
              r.expiraEm.getTime() !== venda.prazo?.getTime() ||
              !!r.unidadeId !== (base.controle === 'UNIDADES'),
          )
        )
          throw new ApplicationError('CONFLICT', 'Reserva incompleta.');
        const unidades = item.reservas.flatMap((r) =>
          r.unidadeId ? [r.unidadeId] : [],
        );
        validarSelecaoUnidades(
          base,
          unidades.length ? unidades : undefined,
          item.quantidade,
          { classificacao: 'PROPRIO_LOJA', localId: item.localId },
          item.id,
        );
      }
    }
    exigirVigencia(venda.prazo, await this.agora());
    return reservas.map((r) => ({
      ...r,
      disponivel: disponiveis.get(r.produtoId)!,
    }));
  }

  async consumir(
    reservas: Awaited<ReturnType<PrismaReservasVenda['prepararConsumo']>>,
    agora: Date,
    chaves: Map<string, string>,
    hashConteudo: string,
  ) {
    const movimentos: string[] = [];
    for (const [itemId, chaveIdempotencia] of chaves) {
      const grupo = reservas.filter((r) => r.itemId === itemId);
      const { vendaId, produtoId, localId, disponivel } = grupo[0];
      const { count } = await this.tx.reservaVenda.updateMany({
        where: {
          ...this.escopo,
          vendaId,
          itemId,
          estado: 'ATIVA',
          id: { in: grupo.map((r) => r.id) },
        },
        data: { estado: 'CONSUMIDA', resolvidaEm: agora },
      });
      if (count !== grupo.length)
        throw new ApplicationError('CONFLICT', 'Consumo incompleto.');
      const unidadesIds = grupo
        .flatMap((r) => (r.unidadeId ? [r.unidadeId] : []))
        .sort();
      await this.estoque.unidades.posicionar(
        produtoId,
        unidadesIds,
        null,
        null,
      );
      const movimento = await this.estoque.registrarMovimento({
        baixaVenda: { vendaId, itemVendaId: itemId, ocorridoEm: agora },
        produtoId,
        localId,
        unidadesIds,
        tipo: 'SAIDA',
        sentido: 'REDUCAO',
        classificacao: 'PROPRIO_LOJA',
        quantidade: grupo.reduce((s, r) => s + r.quantidade, 0),
        custoUnitario: null,
        origem: null,
        destino: 'Venda',
        justificativa: null,
        observacao: null,
        operacaoVinculadaId: null,
        chaveIdempotencia,
        hashConteudo,
        disponivelAnterior: disponivel,
        disponivelPosterior: disponivel,
      });
      movimentos.push(movimento.id);
    }
    return movimentos;
  }
}
