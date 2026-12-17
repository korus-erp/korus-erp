import { randomUUID } from 'node:crypto';
import { minimizeAuditText } from '../audit/audit-text.js';
import type { AuditRepository, AuditValue } from '../audit/audit.repository.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import type { CaixaPagamentoVendaParticipant } from '../caixa/caixa.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import type { EstoqueService } from '../estoque/estoque.service.js';
import type { PrismaEstoqueTransaction } from '../estoque/prisma-estoque.repository.js';
import type { Prisma } from '../generated/prisma/client.js';
import { centavos, decimal } from './calculo-comercial.js';
import { chaveFilha } from './conclusao.js';
import { planejar, type Resolucao } from './pos-venda.js';
import type { PosVenda } from './venda.js';
import type { Pagina, Venda } from './vendas.repository.js';

function somar(valores: { valor: Prisma.Decimal }[]) {
  return valores.reduce((s, v) => s + centavos(v.valor.toFixed(2)), 0n);
}

export class PrismaPosVenda {
  private readonly escopo;
  async nomesResponsaveis() {
    const nomes = await this.tx.$queryRaw<{ usuarioId: string; nome: string }[]>`SELECT * FROM public.korus_vendas_nomes_responsaveis()`;
    return new Map(nomes.map(n => [n.usuarioId, n.nome]));
  }

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly ctx: FilialAuthorizationContext,
    private readonly caixa: CaixaPagamentoVendaParticipant,
    private readonly estoque: PrismaEstoqueTransaction,
    private readonly motor: EstoqueService,
    private readonly auditoria: AuditRepository,
  ) {
    this.escopo = { empresaId: ctx.empresaId, filialId: ctx.filialId };
  }

  private async historico(vendaId: string) {
    const where = { ...this.escopo, vendaId };
    const pagamentos = await this.tx.pagamentoVenda.findMany({
      where,
      orderBy: { ordem: 'asc' },
      include: { estornos: true },
    });
    const itens = await this.tx.itemVenda.findMany({
      where: { ...where, removidoEm: null, liquido: { not: null } },
      orderBy: [{ criadoEm: 'asc' }, { id: 'asc' }],
      include: {
        unidades: {
          where: { liquido: { not: null } },
          orderBy: { unidadeId: 'asc' },
        },
        reservas: { where: { estado: 'CONSUMIDA' } },
        devolucoes: {
          orderBy: { id: 'asc' },
          include: { inspecoes: { select: { quantidade: true } } },
        },
      },
    });
    const saidas = await this.tx.movimentoEstoque.findMany({
      where: { ...where, tipo: 'SAIDA' },
      select: { itemVendaId: true, unidadesIds: true, quantidade: true },
    });
    return {
      pagamentos: pagamentos.map((p) => {
        const estornado = somar(p.estornos);
        return {
          id: p.id,
          ordem: p.ordem,
          meio: p.meio,
          parcelas: p.parcelas,
          confirmadoManualmente: p.confirmadoManualmente,
          recebido: p.recebido.toFixed(2),
          liquido: p.liquido.toFixed(2),
          movimentoId: p.movimentoId,
          estornado: decimal(estornado),
          remanescente: decimal(centavos(p.liquido.toFixed(2)) - estornado),
        };
      }),
      itens: itens.map((i) => {
        const baixa = saidas.find((m) => m.itemVendaId === i.id);
        if (
          baixa?.quantidade !== i.quantidade ||
          i.reservas.reduce((s, r) => s + r.quantidade, 0) !== i.quantidade
        )
          throw new ApplicationError('CONFLICT', 'Baixa incompatível.');
        const unidades =
          i.controleEstoque === 'UNIDADES'
            ? i.unidades
                .filter(
                  (u) =>
                    baixa.unidadesIds.includes(u.unidadeId) &&
                    i.reservas.some((r) => r.unidadeId === u.unidadeId),
                )
                .map((u) => ({
                  unidadeId: u.unidadeId,
                  liquido: u.liquido!.toFixed(2),
                }))
            : null;
        return {
          id: i.id,
          produtoId: i.produtoId,
          quantidade: i.quantidade,
          liquido: i.liquido!.toFixed(2),
          ajusteRateado: i.ajusteRateado!.toFixed(2),
          unidades,
          valorDevolvido: decimal(somar(i.devolucoes)),
          devolucoes: i.devolucoes.map((d) => ({
            id: d.id,
            operacaoId: d.operacaoId,
            quantidade: d.quantidade,
            unidadeId: d.unidadeId,
            pendente:
              d.quantidade - d.inspecoes.reduce((s, r) => s + r.quantidade, 0),
          })),
        };
      }),
    };
  }

  async detalhe(vendaId: string) {
    const v = await this.tx.venda.findFirstOrThrow({
      where: { ...this.escopo, id: vendaId },
      select: { concluidaPor: true, dinheiroRecebido: true, troco: true },
    });
    const { itens, pagamentos } = await this.historico(vendaId);
    const operacoes = await this.operacoes(vendaId);
    return {
      concluidaPor: v.concluidaPor,
      dinheiroRecebido: v.dinheiroRecebido!.toFixed(2),
      troco: v.troco!.toFixed(2),
      pagamentos,
      rateios: itens.map((i) => {
        const devolvida = i.devolucoes.reduce((s, d) => s + d.quantidade, 0);
        return {
          itemId: i.id,
          ajusteRateado: i.ajusteRateado,
          liquido: i.liquido,
          unidades: i.unidades ?? [],
          devolvida,
          remanescente: i.quantidade - devolvida,
          valorDevolvido: i.valorDevolvido,
        };
      }),
      posVenda: operacoes.itens,
    };
  }

  async operacoes(vendaId: string, pagina?: Pagina) {
    const where = {
      ...this.escopo,
      vendaId,
      origemId: null,
      ...(pagina ? { acao: 'DEVOLVER_VENDA' } : {}),
    };
    const rows = await this.tx.operacaoPosVenda.findMany({
      where,
      orderBy: { versao: 'asc' },
      ...(pagina
        ? { skip: (pagina.pagina - 1) * pagina.limite, take: pagina.limite }
        : {}),
      select: {
        id: true,
        acao: true,
        versao: true,
        caixaId: true,
        atorUsuarioId: true,
        ocorridoEm: true,
        estornos: { orderBy: { pagamentoId: 'asc' } },
        itens: {
          orderBy: { id: 'asc' },
          include: {
            inspecoes: {
              orderBy: [{ operacao: { versao: 'asc' } }, { id: 'asc' }],
              select: {
                id: true,
                quantidade: true,
                resultado: true,
                localId: true,
                entradas: { select: { id: true } },
                operacao: {
                  select: {
                    atorUsuarioId: true,
                    versao: true,
                    ocorridoEm: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    const textos = this.ctx.perfil === 'ADMINISTRADOR'
      ? await this.tx.$queryRaw<{
          id: string;
          justificativa: string | null;
          condicao: string | null;
          destinacao: string | null;
        }[]>`SELECT * FROM public.korus_pos_venda_textos(${vendaId}::uuid)`
      : [];
    const nomes = await this.nomesResponsaveis();
    const locais = await this.tx.localEstoque.findMany({
      where: { ...this.escopo, id: { in: rows.flatMap(o => o.itens.flatMap(i => i.inspecoes.flatMap(s => s.localId ? [s.localId] : []))) } },
      select: { id: true, descricao: true },
    });
    const descricoes = new Map(locais.map(l => [l.id, l.descricao]));
    const justificativas = new Map(textos.filter((t) => t.justificativa !== null)
      .map((t) => [t.id, minimizeAuditText(t.justificativa!)]));
    const textosInspecao = new Map(textos.filter((t) => t.condicao !== null)
      .map((t) => [t.id, {
        condicao: minimizeAuditText(t.condicao!),
        destinacao: minimizeAuditText(t.destinacao!),
      }]));
    return {
      total: pagina
        ? await this.tx.operacaoPosVenda.count({ where })
        : rows.length,
      itens: rows.map((o) => ({
        id: o.id,
        acao: o.acao,
        versao: o.versao,
        caixaId: o.caixaId,
        atorUsuarioId: o.atorUsuarioId,
        atorNome: nomes.get(o.atorUsuarioId) ?? null,
        ocorridoEm: o.ocorridoEm,
        justificativa: justificativas.get(o.id) ?? null,
        total: decimal(somar(o.itens)),
        estornos: o.estornos.map((e) => ({
          id: e.id,
          pagamentoOriginalId: e.pagamentoId,
          movimentoOriginalId: e.movimentoOriginalId,
          movimentoId: e.movimentoId,
          valor: e.valor.toFixed(2),
          meio: e.meio,
          confirmadoManualmente: e.confirmadoManualmente,
        })),
        itens: o.itens.map((i) => ({
          id: i.id,
          itemVendaId: i.itemVendaId,
          unidadeId: i.unidadeId,
          quantidade: i.quantidade,
          valor: i.valor.toFixed(2),
          pendente:
            i.quantidade - i.inspecoes.reduce((s, r) => s + r.quantidade, 0),
          inspecoes: i.inspecoes.map((s) => ({
            id: s.id,
            ...s.operacao,
            atorNome: nomes.get(s.operacao.atorUsuarioId) ?? null,
            quantidade: s.quantidade,
            resultado: s.resultado,
            ...(textosInspecao.get(s.id) ?? { condicao: null, destinacao: null }),
            localId: s.localId,
            localDescricao: s.localId ? descricoes.get(s.localId) ?? null : null,
            movimentoId: s.entradas[0]?.id ?? null,
          })),
        })),
      })),
    };
  }

  private async bloquear(vendaId: string, aptas: Resolucao[]) {
    const { empresaId, filialId } = this.escopo;
    const locks = await this.tx.$queryRaw<{ id: string; excluido: boolean }[]>`
      SELECT * FROM public.korus_pos_venda_bloquear_produtos(
        ${empresaId}::uuid, ${filialId}::uuid, ${vendaId}::uuid)`;
    if (aptas.some((a) => !locks.some((p) => p.id === a.produtoId && !p.excluido)))
      throw new ApplicationError(
        'CONFLICT',
        'Produto indisponível para reposição.',
      );
    const destinos = new Map(aptas.map((a) => [a.localId! + a.produtoId, a]));
    for (const chave of [...destinos.keys()].sort()) {
      const a = destinos.get(chave)!;
      await this.estoque.bloquearDestino(a.produtoId, a.localId!);
    }
    for (const produto of [...new Set(aptas.map((a) => a.produtoId))].sort())
      await this.estoque.garantirSaldoParaAtualizacao(produto, 'PROPRIO_LOJA');
    const unidades = aptas.flatMap((a) => (a.unidadeId ? [a.unidadeId] : []));
    if (unidades.length)
      await this.tx.$queryRaw`SELECT id FROM public.unidades_fisicas
      WHERE empresa_id=${empresaId}::uuid AND filial_id=${filialId}::uuid AND id=ANY(${unidades}::uuid[]) ORDER BY id FOR UPDATE`;
  }

  private auditar(
    acao: string,
    entidade: string,
    entidadeId: string,
    depois: AuditValue,
  ) {
    return this.auditoria.append({
      ...this.escopo,
      ator: { tipo: 'USUARIO', usuarioId: this.ctx.usuarioId },
      acao,
      entidade,
      entidadeId,
      escopo: 'OPERACIONAL',
      resultado: 'SUCESSO',
      antes: null,
      depois,
    });
  }

  async executar(venda: Venda, c: PosVenda, hashConteudo: string) {
    const vendaId = venda.id,
      operacaoId = randomUUID(),
      versao = venda.versao + 1;
    const base = { ...this.escopo, vendaId };
    let origemId: string | null = null;
    if (c.acao === 'INSPECIONAR_VENDA') {
      const origem = await this.tx.operacaoPosVenda.findFirst({
        where: {
          ...base,
          ...(c.origemId
            ? { id: c.origemId, acao: 'DEVOLVER_VENDA' }
            : { acao: 'CANCELAR_CONCLUIDA' }),
        },
        select: { id: true },
      });
      if (!origem)
        throw new ApplicationError('NOT_FOUND', 'Operação não encontrada.');
      origemId = origem.id;
    }
    const { itens, pagamentos } = await this.historico(vendaId);
    const plano = planejar(venda, c, itens, pagamentos, origemId);
    const aptas = plano.inspecoes.filter((s) => s.resultado === 'APTO_REVENDA');
    const chaves = aptas.map((_, i) =>
      chaveFilha(c.chaveIdempotencia, 'estoque', i + 1),
    );
    const filhas = plano.estornos.map((e) =>
      chaveFilha(c.chaveIdempotencia, 'caixa', e.pagamentoId),
    );
    for (const chave of [...chaves, ...filhas].sort())
      await this.caixa.bloquearChaveIdempotencia(chave);
    await this.bloquear(vendaId, aptas);
    const caixaId = c.acao === 'INSPECIONAR_VENDA' ? null : c.caixaId;
    if (caixaId) {
      await this.caixa.bloquearCaixaAberto(caixaId);
      const dinheiro = plano.estornos.reduce(
        (s, e) => (e.meio === 'DINHEIRO' ? s + centavos(e.valor) : s),
        0n,
      );
      if (
        dinheiro > 0n &&
        dinheiro > centavos(await this.caixa.saldoDinheiro(caixaId))
      )
        throw new ApplicationError(
          'CONFLICT',
          'Saldo em dinheiro insuficiente.',
        );
    }
    const { ocorridoEm } = await this.tx.operacaoPosVenda.create({
      select: { ocorridoEm: true },
      data: {
        ...base,
        id: operacaoId,
        versao,
        acao: c.acao,
        caixaId,
        justificativa: c.acao === 'INSPECIONAR_VENDA' ? null : c.justificativa,
        origemId,
        atorUsuarioId: this.ctx.usuarioId,
      },
    });
    const vinculo = { ...base, operacaoId };
    if (plano.linhas.length)
      await this.tx.itemPosVenda.createMany({
        data: plano.linhas.map((i) => ({ ...vinculo, ...i })),
      });
    const inspecoes = [];
    const inspecoesAuditadas = [];
    let indice = 0;
    for (const { produtoId, unidadeId, ...s } of plano.inspecoes) {
      await this.tx.inspecaoVenda.create({
        data: { ...vinculo, ...s },
        select: { id: true },
      });
      let movimentoId: string | null = null;
      if (s.localId) {
        const entrada = await this.motor.reporVendaNaTransacao(
          this.estoque,
          this.ctx,
          {
            chaveIdempotencia: chaves[indice++],
            tipo: 'ENTRADA',
            classificacao: 'PROPRIO_LOJA',
            produtoId,
            quantidade: s.quantidade,
            localId: s.localId,
            origem: 'Pós-venda',
            operacaoVinculadaId: s.id,
            ...(unidadeId ? { unidadesIds: [unidadeId] } : {}),
          },
        );
        if (entrada.repetido)
          throw new ApplicationError('CONFLICT', 'Entrada já registrada.');
        movimentoId = entrada.movimento.id;
      }
      const efeito = {
        id: s.id,
        operacaoId,
        itemPosVendaId: s.itemPosVendaId,
        produtoId,
        unidadeId,
        resultado: s.resultado,
        localId: s.localId,
        quantidade: s.quantidade,
        movimentoId,
      };
      inspecoes.push(efeito);
      const efeitoAuditado = { ...efeito, destinacao: minimizeAuditText(s.destinacao) };
      inspecoesAuditadas.push(efeitoAuditado);
      await this.auditar(
        'INSPECIONAR_ITEM_VENDA',
        'INSPECAO_VENDA',
        s.id,
        efeitoAuditado,
      );
    }
    const estornos = [];
    if (caixaId)
      for (const [i, e] of plano.estornos.entries()) {
        const movimentoId = await this.caixa.registrarEstornoVenda(
          {
            pagamentoId: e.pagamentoId,
            vendaId,
            caixaId,
            meio: e.meio,
            valor: e.valor,
            hashConteudo,
            chaveIdempotencia: filhas[i],
          },
          operacaoId,
        );
        await this.tx.estornoVenda.create({
          data: { ...vinculo, ...e, caixaId, movimentoId },
        });
        const efeito = { ...e, caixaId, movimentoId, operacaoId };
        estornos.push(efeito);
        await this.auditar('ESTORNO_VENDA', 'ESTORNO_VENDA', e.id, efeito);
      }
    const alterada = await this.tx.venda.updateMany({
      where: {
        ...this.escopo,
        id: vendaId,
        versao: venda.versao,
        estado: venda.estado,
      },
      data: { estado: plano.estado, versao },
    });
    if (!alterada.count)
      throw new ApplicationError('CONFLICT', 'Versão incompatível.');
    const resultado = {
      operacaoId,
      origemId,
      caixaId,
      ocorridoEm: ocorridoEm.toISOString(),
      total: plano.total,
      itens: plano.linhas.map((i) => ({
        ...i,
        resultado:
          plano.inspecoes.find((s) => s.itemPosVendaId === i.id)?.resultado ??
          'PENDENTE_INSPECAO',
      })),
      inspecoes,
      estornos,
    };
    return { venda: { ...venda, estado: plano.estado, versao }, resultado, inspecoesAuditadas };
  }
}
