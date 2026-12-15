import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { centavos, decimal } from './calculo-comercial.js';
import type { concluirVenda } from './venda.js';
import type { Comercial, Item } from './vendas.repository.js';

export type Conclusao = ReturnType<typeof concluirVenda>;

export function liquidar(
  totalLiquido: string,
  entradas: Conclusao['pagamentos'],
) {
  const total = centavos(totalLiquido);
  let dinheiro = 0n,
    eletronico = 0n;
  for (const p of entradas) {
    if (p.meio === 'DINHEIRO') dinheiro += centavos(p.recebido);
    else eletronico += centavos(p.recebido);
  }
  let falta = total - eletronico;
  if ((total === 0n && entradas.length) || falta < 0n || dinheiro < falta)
    throw new ApplicationError(
      'CONFLICT',
      'Pagamentos incompatíveis com o total da venda.',
    );
  const troco = decimal(dinheiro - falta);
  const pagamentos = entradas.map((p, i) => {
    const valor = centavos(p.recebido);
    const liquido = p.meio === 'DINHEIRO' && falta < valor ? falta : valor;
    if (p.meio === 'DINHEIRO') falta -= liquido;
    return { ...p, ordem: i + 1, liquido: decimal(liquido) };
  });
  return { dinheiroRecebido: decimal(dinheiro), troco, pagamentos };
}

// HALF_UP. O erro com sinal indica as cotas mais distantes do ideal.
// O índice desempata na ordem de criação/ID recebida ou no UUID da unidade.
function distribuir(valor: bigint, pesos: bigint[]) {
  const soma = pesos.reduce((s, p) => s + p, 0n);
  if (!soma) return pesos.map(() => 0n);
  const cotas = pesos.map((p) => (2n * valor * p + soma) / (2n * soma));
  const residual = valor - cotas.reduce((s, c) => s + c, 0n);
  if (residual !== 0n) {
    const passo = residual > 0n ? 1n : -1n;
    const erros = pesos
      .map((p, i) => ({ i, erro: passo * (valor * p - cotas[i] * soma) }))
      .sort((a, b) =>
        a.erro === b.erro ? a.i - b.i : a.erro > b.erro ? -1 : 1,
      );
    // Cada arredondamento difere da cota exata em no máximo meio centavo.
    for (let j = 0; j < Number(passo * residual); j++)
      cotas[erros[j].i] += passo;
  }
  return cotas;
}

export function ratear(
  itens: Pick<Item, 'id' | 'precoUnitario' | 'quantidade' | 'unidadesIds'>[],
  comercial: Pick<Comercial, 'ajuste' | 'valorMonetario'>,
) {
  const sinal = comercial.ajuste?.tipo === 'DESCONTO' ? -1n : 1n;
  const bases = itens.map(
    (i) => centavos(i.precoUnitario) * BigInt(i.quantidade),
  );
  const ajustes = distribuir(centavos(comercial.valorMonetario), bases);
  return itens.map((item, i) => {
    const ids = [...item.unidadesIds].sort();
    const preco = centavos(item.precoUnitario);
    const cotas = distribuir(
      ajustes[i],
      ids.map(() => preco),
    );
    return {
      itemId: item.id,
      ajusteRateado: decimal(ajustes[i]),
      liquido: decimal(bases[i] + sinal * ajustes[i]),
      unidades: ids.map((unidadeId, j) => ({
        unidadeId,
        liquido: decimal(preco + sinal * cotas[j]),
      })),
    };
  });
}

export function chaveFilha(
  chave: string,
  participante: 'estoque' | 'caixa',
  alvo: string | number,
) {
  const h = createHash('sha256')
    .update(['venda', chave, participante, alvo].join(':'))
    .digest('hex');
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    '8' + h.slice(13, 16),
    'a' + h.slice(17, 20),
    h.slice(20, 32),
  ].join('-');
}
