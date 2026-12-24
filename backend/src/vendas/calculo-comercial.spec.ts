import { randomUUID } from 'node:crypto';
import {
  calcular,
  padrao,
  fotografar,
  subtotal,
  normalizar,
  type Ajuste,
} from './calculo-comercial.js';
import {
  ajustar,
  configurarPolitica,
  decidir,
  solicitar,
  filtroFila,
} from './venda.js';
import type { Item } from './vendas.repository.js';

describe('MVP-17', () => {
  const politica = {
    ...padrao,
    limiteDescontoPercentual: '10.00',
    limiteAcrescimoPercentual: '10.00',
  };
  const desconto: Ajuste = {
    tipo: 'DESCONTO',
    modalidade: 'PERCENTUAL',
    valor: '10.00',
  };
  const controle = { chaveIdempotencia: randomUUID(), versaoEsperada: 1 };
  const venda = randomUUID();
  it.each(['5000.00', '4000.00'])(
    'B05 exige decisão para ajuste adicional com catálogo de %s na conversão',
    (precoCatalogo) => {
      const origem = [{ precoUnitario: '4500.00', precoCatalogo }];
      expect(calcular('4500.00', null, politica, origem)).toMatchObject({
        totalLiquido: '4500.00',
        exigeAprovacao: false,
      });
      expect(calcular('4500.00', desconto, politica, origem)).toMatchObject({
        totalLiquido: '4050.00',
        limite: '10.00',
        exigeAprovacao: true,
        divergenciaPrecoOrcamento: true,
      });
      expect(
        calcular('4500.00', { tipo: 'ACRESCIMO', modalidade: 'FIXO', valor: '0.01' }, politica, origem),
      ).toMatchObject({ totalLiquido: '4500.01', exigeAprovacao: true });
    },
  );
  it('não cria ajustes implícitos', () => {
    expect(calcular('10.00', null, padrao)).toMatchObject({
      valorMonetario: '0.00',
      totalLiquido: '10.00',
      exigeAprovacao: false,
    });
    expect(
      calcular('10.00', { ...desconto, valor: '0.00' }, padrao).exigeAprovacao,
    ).toBe(false);
  });
  it.each(['DESCONTO', 'ACRESCIMO'] as const)(
    'compara %s antes de arredondar percentual e após arredondar limite fixo',
    (tipo) => {
      for (const [valor, exige] of [
        ['9.99', false],
        ['10.00', false],
        ['10.01', true],
      ] as const)
        expect(
          calcular('0.01', { ...desconto, tipo, valor }, politica),
        ).toMatchObject({ exigeAprovacao: exige, valorMonetario: '0.00' });
      for (const [valor, exige] of [
        ['1.23', false],
        ['1.24', false],
        ['1.25', true],
      ] as const)
        expect(
          calcular('12.35', { tipo, modalidade: 'FIXO', valor }, politica),
        ).toMatchObject({ exigeAprovacao: exige, limiteMonetario: '1.24' });
      expect(calcular('12.35', { ...desconto, tipo }, padrao)).toMatchObject({
        valorMonetario: '1.24',
        totalLiquido: tipo === 'DESCONTO' ? '11.11' : '13.59',
        exigeAprovacao: true,
      });
      for (const base of ['0.00', '1.23'])
        expect(() =>
          calcular(base, { tipo, modalidade: 'FIXO', valor: '1.24' }, padrao),
        ).toThrow();
    },
  );
  it('limite integral, sem perda de centavos no agregado ou multiplicação', () => {
    const valor = '100.00';
    const base = '9999999999999999999999999999.99';
    expect(
      calcular(
        base,
        { ...desconto, valor },
        { ...padrao, limiteDescontoPercentual: valor },
      ),
    ).toMatchObject({ totalLiquido: '0.00', exigeAprovacao: false });
    expect(
      calcular(base, { ...desconto, valor: '33.33' }, padrao).valorMonetario,
    ).toBe('3333000000000000000000000000.00');
    expect(() =>
      calcular(base, { ...desconto, tipo: 'ACRESCIMO' }, padrao),
    ).toThrow();
    expect(
      subtotal([
        { precoUnitario: '999999999.99', quantidade: 2147483647 },
        { precoUnitario: '0.01', quantidade: 1 },
      ]),
    ).toBe('2147483646978525163.54');
    expect(() => subtotal([{ precoUnitario: base, quantidade: 2 }])).toThrow();
  });
  it.each([
    -1,
    '-1',
    '1.234',
    '1e2',
    '100.01',
    false,
    '1'.repeat(29),
    ' 1',
    '1,00',
    null,
  ])('recusa percentual %s', (valor) =>
    expect(() => normalizar(valor, true)).toThrow(),
  );
  it('rejeita autoridade externa, comandos mistos e justificativas ausentes', () => {
    for (const extra of [
      { subtotal: '0.00' },
      { tipo: 'SEM_AJUSTE' },
      { modalidade: 'ITEM' },
      { valor: 1 },
      { itens: [] },
      { tipo: 'OUTRO' },
    ])
      expect(() =>
        ajustar(venda, { ...controle, ...desconto, ...extra }),
      ).toThrow();
    expect(() =>
      configurarPolitica({
        ...controle,
        escopo: 'FILIAL',
        prazoReservaMinutos: 10,
        limiteDescontoPercentual: '1',
      }),
    ).toThrow();
    expect(() =>
      decidir(venda, venda, { ...controle, decisao: 'REJEITAR' }),
    ).toThrow();
    expect(() =>
      solicitar(venda, { ...controle, justificativa: ' ' }),
    ).toThrow();
    expect(() => filtroFila({ estado: 'OUTRO' })).toThrow();
  });
  it('ordena unidades e itens sem custo, distingue nova versão mesmo com valores iguais', () => {
    const item = {
      id: 'a',
      produtoId: 'p',
      localId: 'l',
      quantidade: 2,
      precoUnitario: '1.00',
      unidadesIds: ['b', 'a'],
      precoCusto: '9.99',
      reservas: [],
      nomeProduto: 'X',
      controleEstoque: 'UNIDADES',
    };
    const outro = { ...item, id: 'b' };
    const foto = (itens: Item[], versao = 1) =>
      fotografar(
        { empresaId: 'e', filialId: 'f' },
        venda,
        versao,
        itens,
        calcular('4.00', desconto, politica),
        politica,
      );
    const original = foto([item, outro]);
    expect(JSON.stringify(original)).not.toContain('precoCusto');
    expect(foto([outro, { ...item, unidadesIds: ['a', 'b'] }]).hash).toBe(
      original.hash,
    );
    expect(foto([outro, item], 2).hash).not.toBe(original.hash);
    expect(foto([outro, { ...item, unidadesIds: ['a', 'c'] }]).hash).not.toBe(
      original.hash,
    );
  });
});
