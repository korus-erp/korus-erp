import { randomUUID } from 'node:crypto';
import { concluirVenda, hashComando } from './venda.js';
import { liquidar, ratear, chaveFilha } from './conclusao.js';
import { calcular as calcularAjuste, centavos, decimal, padrao, subtotal } from './calculo-comercial.js';

const id = randomUUID(),
  chaveIdempotencia = randomUUID();
const comando = (pagamentos: unknown) =>
  concluirVenda(id, { versaoEsperada: 1, chaveIdempotencia, pagamentos });
const calcular = (total: string, pagamentos: unknown) =>
  liquidar(total, comando(pagamentos).pagamentos);
const dinheiro = (valorRecebido: string) => ({
  meio: 'DINHEIRO',
  valorRecebido,
});
const pix = { meio: 'PIX', valor: '1.00', confirmadoManualmente: true };
const credito = { ...pix, meio: 'CARTAO_CREDITO', parcelas: 1 };
const debito = { ...pix, meio: 'CARTAO_DEBITO' };
describe('MVP-18', () => {
  it('calcula o troco sobre o líquido após débito', () => {
    expect(
      calcular('3000.00', [
        { ...debito, valor: '2200.00' },
        dinheiro('1000.00'),
      ]),
    ).toMatchObject({
      dinheiroRecebido: '1000.00',
      troco: '200.00',
      pagamentos: [{ liquido: '2200.00' }, { liquido: '800.00' }],
    });
  });
  it('mantém cartões distintos, inclusive nos limites de parcelas', () => {
    expect(
      calcular('3', [
        pix,
        credito,
        { ...credito, parcelas: 99 },
      ]).pagamentos.map((p) => p.parcelas),
    ).toEqual([null, 1, 99]);
  });
  it('aloca por ordem, inclusive entrada integralmente devolvida', () => {
    expect(
      calcular('2.01', [
        dinheiro('1'),
        dinheiro('1'),
        pix,
        dinheiro('3'),
      ]).pagamentos.map((p) => p.liquido),
    ).toEqual(['1.00', '0.01', '1.00', '0.00']);
    expect(calcular('1', [dinheiro('1')]).troco).toBe('0.00');
    expect(calcular('0', []).pagamentos).toEqual([]);
  });
  it('preserva 50 entradas máximas sem overflow de agregado', () => {
    const pagamentos = Array.from({ length: 50 }, () =>
      dinheiro('999999999.99'),
    );
    expect(calcular('0.01', pagamentos)).toMatchObject({
      dinheiroRecebido: '49999999999.50',
      troco: '49999999999.49',
    });
    expect(() => comando([...pagamentos, pix])).toThrow();
  });
  it.each([0, -1, 1.5, 100, '1', null, undefined])(
    'recusa parcelas %s',
    (parcelas) => expect(() => comando([{ ...credito, parcelas }])).toThrow(),
  );
  it.each([0, '0', '1.001', 'NaN', '-1', '1e2', '1000000000.00', null])(
    'recusa valor %s',
    (valor) => expect(() => comando([{ ...pix, valor }])).toThrow(),
  );
  it.each([
    { ...pix, parcelas: 1 },
    { ...pix, confirmadoManualmente: false },
    { ...debito, cvv: '123' },
    { ...credito, numeroCartao: '123' },
    { ...dinheiro('2'), troco: '1' },
    { meio: 'OUTRO' },
    null,
  ])('recusa campos de pagamento inválidos %j', (p) =>
    expect(() => comando([p])).toThrow(),
  );
  it('recusa falta de cobertura, excesso eletrônico e pagamentos em venda gratuita', () => {
    expect(() => calcular('2', [pix])).toThrow();
    expect(() => calcular('0.99', [pix, dinheiro('1')])).toThrow();
    expect(() => calcular('0', [dinheiro('1')])).toThrow();
  });
  it('normaliza antes do hash e distingue namespaces', () => {
    expect(hashComando(comando([dinheiro('1')]))).toBe(
      hashComando(comando([dinheiro('1.00')])),
    );
    expect(chaveFilha(id, 'caixa', 1)).not.toBe(chaveFilha(id, 'estoque', 1));
  });
  it('B05 rateia o ajuste global entre origem e adicional com desempate por unidade', () => {
    const itens = [
      { id: 'origem', precoUnitario: '1.00', quantidade: 2, unidadesIds: ['b', 'a'] },
      { id: 'adicional', precoUnitario: '1.00', quantidade: 1, unidadesIds: [] },
    ];
    const calculo = calcularAjuste(
      subtotal(itens),
      { tipo: 'DESCONTO', modalidade: 'PERCENTUAL', valor: '0.50' },
      { ...padrao, limiteDescontoPercentual: '10.00' },
      [{ precoUnitario: '1.00', precoCatalogo: '1.50' }],
    );
    expect(calculo).toMatchObject({ totalLiquido: '2.98', exigeAprovacao: true });
    expect(ratear(itens, calculo)).toEqual([
      {
        itemId: 'origem', ajusteRateado: '0.01', liquido: '1.99',
        unidades: [{ unidadeId: 'a', liquido: '1.00' }, { unidadeId: 'b', liquido: '0.99' }],
      },
      { itemId: 'adicional', ajusteRateado: '0.01', liquido: '0.99', unidades: [] },
    ]);
  });

  it('conserva centavos em excessos, resíduos, preços zero e desconto integral', () => {
    const itens = [0, 1, 1, 1, 1, 7].map((n, i) => ({
      id: String(i),
      quantidade: 3,
      precoUnitario: decimal(BigInt(n)),
      unidadesIds: ['c', 'a', 'b'],
    }));
    for (const tipo of ['DESCONTO', 'ACRESCIMO'] as const)
      for (let n = 0n; n <= 33n; n++) {
        const valor = decimal(n);
        const r = ratear(itens, {
          ajuste: { tipo, modalidade: 'FIXO', valor },
          valorMonetario: valor,
        });
        expect(r.reduce((s, i) => s + centavos(i.ajusteRateado), 0n)).toBe(n);
        expect(r.reduce((s, i) => s + centavos(i.liquido), 0n)).toBe(
          tipo === 'DESCONTO' ? 33n - n : 33n + n,
        );
        for (const item of r) {
          expect(item.unidades.map((u) => u.unidadeId)).toEqual([
            'a',
            'b',
            'c',
          ]);
          expect(
            item.unidades.reduce((s, u) => s + centavos(u.liquido), 0n),
          ).toBe(centavos(item.liquido));
        }
      }
    expect(
      ratear([itens[0]], { ajuste: null, valorMonetario: '0.00' })[0].liquido,
    ).toBe('0.00');
  });
});
