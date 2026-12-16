import { randomUUID } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import type { MeioPagamento } from '../caixa/caixa.js';
import { centavos, decimal } from './calculo-comercial.js';
import type { PosVenda } from './venda.js';
import type { Venda } from './vendas.repository.js';

export type Vendido = {
  id: string;
  produtoId: string;
  quantidade: number;
  liquido: string;
  unidades: { unidadeId: string; liquido: string }[] | null;
  devolucoes: {
    id: string;
    operacaoId: string;
    quantidade: number;
    unidadeId: string | null;
    pendente: number;
  }[];
};
type Pagamento = {
  id: string;
  meio: MeioPagamento;
  movimentoId: string | null;
  remanescente: string;
};
type Destino = PosVenda['itens'][number];
type Linha = {
  id: string;
  itemVendaId: string;
  produtoId: string;
  unidadeId: string | null;
  quantidade: number;
  valor: string;
};
export type Resolucao = {
  id: string;
  itemPosVendaId: string;
  produtoId: string;
  unidadeId: string | null;
  quantidade: number;
  resultado: 'APTO_REVENDA' | 'NAO_APTO_REVENDA';
  localId: string | null;
  condicao: string;
  destinacao: string;
};

function conflito(): never {
  throw new ApplicationError(
    'CONFLICT',
    'Pós-venda incompatível com o histórico.',
  );
}

// Diferença de cotas acumuladas HALF_UP. A última cota é o líquido inteiro.
export function proporcional(
  liquido: string,
  vendida: number,
  anterior: number,
  quantidade: number,
) {
  if (anterior < 0 || quantidade <= 0 || anterior + quantidade > vendida)
    conflito();
  const total = centavos(liquido),
    n = BigInt(vendida);
  const cota = (q: number) => (2n * total * BigInt(q) + n) / (2n * n);
  return cota(anterior + quantidade) - cota(anterior);
}

function alocarEstornos(
  comando: PosVenda,
  pagamentos: Pagamento[],
  total: bigint,
) {
  if (comando.acao === 'INSPECIONAR_VENDA') return [];
  let saldo = total;
  const estornos = comando.estornos.map((e) => {
    const p = pagamentos.find((p) => p.id === e.pagamentoOriginalId);
    if (!p?.movimentoId || centavos(e.valor) > centavos(p.remanescente))
      conflito();
    if (e.confirmadoManualmente !== (p.meio !== 'DINHEIRO'))
      throw new ApplicationError(
        'VALIDATION',
        'Confirmação incompatível com o meio.',
      );
    saldo -= centavos(e.valor);
    return {
      id: randomUUID(),
      pagamentoId: p.id,
      movimentoOriginalId: p.movimentoId,
      meio: p.meio,
      valor: e.valor,
      confirmadoManualmente: e.confirmadoManualmente,
    };
  });
  if (saldo !== 0n) conflito();
  return estornos;
}

export function planejar(
  venda: Venda,
  comando: PosVenda,
  itens: Vendido[],
  pagamentos: Pagamento[],
  origemId: string | null,
) {
  const posterior = comando.acao === 'INSPECIONAR_VENDA';
  const cancelar = comando.acao === 'CANCELAR_CONCLUIDA';
  if (
    !venda.concluidaEm ||
    venda.versao !== comando.versaoEsperada ||
    (posterior
      ? !origemId
      : venda.estado !== 'CONCLUIDA' &&
        (cancelar || venda.estado !== 'DEVOLVIDA_PARCIAL'))
  )
    conflito();
  const linhas: Linha[] = [],
    inspecoes: Resolucao[] = [];
  const saldos = new Map(
    itens.map((i) => [
      i.id,
      {
        item: i,
        devolvida: i.devolucoes.reduce((s, d) => s + d.quantidade, 0),
        usadas: new Set(i.devolucoes.map((d) => d.unidadeId)),
        pendencias: i.devolucoes
          .filter((d) => d.operacaoId === origemId)
          .map((d) => ({ ...d })),
      },
    ]),
  );
  let total = 0n;
  function resolver(
    d: Destino,
    itemPosVendaId: string,
    produtoId: string,
    unidadeId: string | null,
    quantidade: number,
  ) {
    if (d.resultado === 'PENDENTE_INSPECAO') return;
    inspecoes.push({
      id: randomUUID(),
      itemPosVendaId,
      produtoId,
      unidadeId,
      quantidade,
      resultado: d.resultado,
      localId: d.localId,
      condicao: d.condicao,
      destinacao: d.destinacao,
    });
  }
  for (const d of comando.itens) {
    const saldo = saldos.get(d.itemVendaId);
    if (!saldo || !!saldo.item.unidades !== !!d.unidadesIds) conflito();
    const { item } = saldo;
    for (const unidadeId of d.unidadesIds ?? [null]) {
      const quantidade = unidadeId ? 1 : d.quantidade;
      if (posterior) {
        let falta = quantidade;
        for (const p of saldo.pendencias) {
          if (p.unidadeId !== unidadeId || !p.pendente) continue;
          const q = Math.min(p.pendente, falta);
          resolver(d, p.id, item.produtoId, unidadeId, q);
          p.pendente -= q;
          falta -= q;
          if (!falta) break;
        }
        if (falta) conflito();
        continue;
      }
      if (saldo.devolvida + quantidade > item.quantidade) conflito();
      let valor: bigint;
      if (unidadeId) {
        const u = item.unidades?.find((u) => u.unidadeId === unidadeId);
        if (!u || saldo.usadas.has(unidadeId)) conflito();
        saldo.usadas.add(unidadeId);
        valor = centavos(u.liquido);
      } else
        valor = proporcional(
          item.liquido,
          item.quantidade,
          saldo.devolvida,
          quantidade,
        );
      saldo.devolvida += quantidade;
      total += valor;
      const id = randomUUID();
      linhas.push({
        id,
        itemVendaId: item.id,
        produtoId: item.produtoId,
        unidadeId,
        quantidade,
        valor: decimal(valor),
      });
      resolver(d, id, item.produtoId, unidadeId, quantidade);
    }
  }
  const integral = [...saldos.values()].every(
    (s) => s.devolvida === s.item.quantidade,
  );
  if (cancelar && !integral) conflito();
  const estado: Venda['estado'] = posterior
    ? venda.estado
    : cancelar
      ? 'CANCELADA'
      : integral
        ? 'DEVOLVIDA_INTEGRAL'
        : 'DEVOLVIDA_PARCIAL';
  return {
    linhas,
    inspecoes,
    estado,
    total: decimal(total),
    estornos: alocarEstornos(comando, pagamentos, total),
  };
}
