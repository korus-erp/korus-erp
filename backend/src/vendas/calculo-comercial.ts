import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { RevisarAjusteError } from '../common/errors/revisar-ajuste.js';
import type { Item } from './vendas.repository.js';

export type Ajuste = {
  tipo: 'DESCONTO' | 'ACRESCIMO';
  modalidade: 'FIXO' | 'PERCENTUAL';
  valor: string;
};
export type Politica = {
  id: string | null;
  versao: number;
  limiteDescontoPercentual: string;
  limiteAcrescimoPercentual: string;
};
export const padrao: Politica = {
  id: null,
  versao: 0,
  limiteDescontoPercentual: '0.00',
  limiteAcrescimoPercentual: '0.00',
};

export function centavos(valor: unknown) {
  if (
    typeof valor !== 'string' ||
    !/^(0|[1-9]\d{0,27})(\.\d{1,2})?$/.test(valor)
  )
    throw new ApplicationError('VALIDATION', 'Decimal inválido.');
  const [inteiro, fracao = ''] = valor.split('.');
  return BigInt(inteiro + fracao.padEnd(2, '0'));
}

export function decimal(n: bigint) {
  if (n < 0n || n >= 10n ** 30n)
    throw new ApplicationError(
      'CONFLICT',
      'Total fora da capacidade monetária.',
    );
  return (n / 100n).toString() + '.' + (n % 100n).toString().padStart(2, '0');
}

export function normalizar(valor: unknown, percentual: boolean) {
  const n = centavos(valor);
  if (percentual && n > 10000n)
    throw new ApplicationError('VALIDATION', 'Percentual acima de 100%.');
  return decimal(n);
}

export function subtotal(itens: Pick<Item, 'quantidade' | 'precoUnitario'>[]) {
  return decimal(
    itens.reduce(
      (s, i) => s + centavos(i.precoUnitario) * BigInt(i.quantidade),
      0n,
    ),
  );
}

// ROUND_HALF_UP para operandos não negativos em centavos e centésimos de percentual.
function aplicar(base: bigint, taxa: bigint) {
  return (base * taxa + 5000n) / 10000n;
}

export function calcular(
  subtotal: string,
  ajuste: Ajuste | null,
  politica: Politica,
  origens: readonly { precoUnitario: string; precoCatalogo: string }[] = [],
) {
  const base = centavos(subtotal);
  const desconto = ajuste?.tipo === 'DESCONTO';
  const limite = ajuste
    ? desconto
      ? politica.limiteDescontoPercentual
      : politica.limiteAcrescimoPercentual
    : '0.00';
  const taxa = centavos(limite);
  const teto = aplicar(base, taxa);
  const percentual = ajuste?.modalidade === 'PERCENTUAL';
  const informado = centavos(ajuste?.valor ?? '0');
  if ((percentual && informado > 10000n) || (!percentual && informado > base))
    throw new RevisarAjusteError();
  const valor = percentual ? aplicar(base, informado) : informado;
  const divergencia = origens.some(
    (o) => centavos(o.precoUnitario) !== centavos(o.precoCatalogo),
  );
  return {
    subtotal,
    ajuste,
    valorMonetario: decimal(valor),
    totalLiquido: decimal(desconto ? base - valor : base + valor),
    limite,
    limiteMonetario: decimal(teto),
    ...(divergencia ? { divergenciaPrecoOrcamento: true } : {}),
    exigeAprovacao: (divergencia && ajuste !== null) || informado > (percentual ? taxa : teto),
  };
}

export function fotografar(
  escopo: { empresaId: string; filialId: string },
  vendaId: string,
  versaoComercial: number,
  itens: Item[],
  calculo: ReturnType<typeof calcular>,
  politica: Politica,
) {
  const linhas = itens
    .map(
      ({ id, produtoId, localId, quantidade, precoUnitario, unidadesIds }) => ({
        id,
        produtoId,
        localId,
        quantidade,
        precoUnitario,
        unidadesIds: [...unidadesIds].sort(),
      }),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const fotografia = {
    empresaId: escopo.empresaId,
    filialId: escopo.filialId,
    vendaId,
    versaoComercial,
    itens: linhas,
    ...calculo,
    politica,
  };
  return {
    fotografia,
    hash: createHash('sha256').update(JSON.stringify(fotografia)).digest('hex'),
  };
}
