import { randomUUID } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { decimal } from './calculo-comercial.js';
import { proporcional, planejar, type Vendido } from './pos-venda.js';
import { posVenda } from './venda.js';
import type { Venda } from './vendas.repository.js';

describe('MVP-19 — rateio acumulado', () => {
  it.each([
    [1, 8],
    [0, 7],
    [9, 18],
    [135, 40],
    [2011, 103],
    [20001, 103],
    [1000000, 53],
  ])(
    'conserva %i centavos em %i partes, independentemente do agrupamento',
    (valor, q) => {
      for (const grupo of [1, 2, 3, 7, 15, q]) {
        let soma = 0n;
        for (let i = 0; i < q; i += grupo) {
          const parcela = proporcional(
            decimal(BigInt(valor)),
            q,
            i,
            Math.min(grupo, q - i),
          );
          expect(parcela).toBeGreaterThanOrEqual(0n);
          soma += parcela;
          expect(soma).toBeLessThanOrEqual(BigInt(valor));
          expect(soma).toBe(
            proporcional(decimal(BigInt(valor)), q, 0, Math.min(i + grupo, q)),
          );
        }
        expect(soma).toBe(BigInt(valor));
      }
    },
  );
  it('aplica HALF_UP em meio centavo e rejeita excedentes', () => {
    expect(proporcional('0.01', 2, 0, 1)).toBe(1n);
    expect(proporcional('0.01', 2, 1, 1)).toBe(0n);
    expect(
      proporcional('9999999999999999999999.99', 2147483647, 0, 2147483647),
    ).toBe(999999999999999999999999n);
    expect(() => proporcional('0.00', 2, 1, 2)).toThrow();
  });
});

describe('MVP-19 — seleção e alocação', () => {
  const venda: Venda = {
    id: randomUUID(),
    caixaId: randomUUID(),
    criadaEm: new Date(),
    concluidaEm: new Date(),
    expiraEm: new Date(0),
    estado: 'CONCLUIDA',
    versao: 4,
    vendedorId: randomUUID(),
    clienteId: randomUUID(),
  };
  const item: Vendido = {
    id: randomUUID(),
    produtoId: randomUUID(),
    quantidade: 3,
    liquido: '0.01',
    unidades: null,
    devolucoes: [],
  };
  const destino = {
    itemVendaId: item.id,
    quantidade: 1,
    resultado: 'PENDENTE_INSPECAO',
  };
  const base = {
    versaoEsperada: 4,
    chaveIdempotencia: randomUUID(),
    caixaId: venda.caixaId,
    justificativa: 'Registro',
    itens: [destino],
    estornos: [],
  };
  const parse = (extra: object = {}) =>
    posVenda(venda.id, { ...base, ...extra }, 'DEVOLVER_VENDA');
  it('aceita parcela de valor zero sem estorno', () => {
    expect(planejar(venda, parse(), [item], [], null)).toMatchObject({
      total: '0.00',
      estornos: [],
      estado: 'DEVOLVIDA_PARCIAL',
    });
  });
  it('exige dados estritos, local e condição conforme o resultado', () => {
    for (const extra of [
      { total: '0.00' },
      { caixaId: undefined },
      { justificativa: '' },
      { itens: [{ ...destino, resultado: 'APTO_REVENDA' }] },
      { itens: [{ ...destino, localId: randomUUID() }] },
      { itens: [{ ...destino, unidadesIds: [item.id, item.id] }] },
      {
        estornos: [
          { pagamentoOriginalId: randomUUID(), valor: '1.00', meio: 'PIX' },
        ],
      },
    ])
      expect(() => parse(extra)).toThrow();
  });
  it('respeita o líquido individual, o meio e o teto de cada pagamento misto', () => {
    const u = randomUUID();
    const vendido = {
      ...item,
      quantidade: 2,
      liquido: '15.00',
      unidades: [
        { unidadeId: u, liquido: '7.51' },
        { unidadeId: randomUUID(), liquido: '7.49' },
      ],
    };
    const pix = {
      id: randomUUID(),
      meio: 'PIX' as const,
      movimentoId: randomUUID(),
      remanescente: '5.00',
    };
    const dinheiro = {
      ...pix,
      id: randomUUID(),
      meio: 'DINHEIRO' as const,
      remanescente: '10.00',
    };
    const itens = [{ ...destino, unidadesIds: [u] }];
    const comando = (a: string, b: string) =>
      parse({
        itens,
        estornos: [
          {
            pagamentoOriginalId: pix.id,
            valor: a,
            confirmadoManualmente: true,
          },
          { pagamentoOriginalId: dinheiro.id, valor: b },
        ],
      });
    const calcular = (a: string, b: string) =>
      planejar(venda, comando(a, b), [vendido], [pix, dinheiro], null);
    expect(calcular('5', '2.51')).toMatchObject({
      total: '7.51',
      linhas: [{ unidadeId: u }],
    });
    expect(() => calcular('5.01', '2.50')).toThrow();
    expect(() => calcular('5', '2.50')).toThrow();
    expect(() =>
      planejar(
        venda,
        parse({ itens: [...itens, ...itens] }),
        [vendido],
        [],
        null,
      ),
    ).toThrow();
  });
});
