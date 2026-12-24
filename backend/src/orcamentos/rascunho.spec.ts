import { randomUUID } from 'node:crypto';
import { calcular, comando, paginacao } from './rascunho.js';

const a = randomUUID(),
  b = randomUUID();
const chaveIdempotencia = randomUUID();
const itens = [
  { produtoId: a, quantidade: 1 },
  { produtoId: b, quantidade: 1 },
  { produtoId: b, quantidade: 1 },
];
const produto = (produtoId: string, precoUnitario: string) => ({
  produtoId,
  nome: 'Produto',
  precoUnitario,
  capturadoEm: new Date(),
});
it('consolida os produtos e calcula a proposta sem caixa nem saldo', () => {
  const dados = comando({ chaveIdempotencia, itens, frete: '150.00' }, false);
  expect(
    calcular(dados, [produto(a, '2499.90'), produto(b, '649.95')]),
  ).toMatchObject({
    subtotal: '3799.80',
    total: '3949.80',
    itens: [{ total: '2499.90' }, { quantidade: 2, total: '1299.90' }],
  });
});
it('valida paginação e normaliza frete e texto', () => {
  expect(paginacao({})).toEqual({ pagina: 1, limite: 20 });
  expect(() => paginacao({ limite: '101' })).toThrow();
  expect(
    comando(
      { chaveIdempotencia, itens, frete: '0.005', observacoes: 'a\r\nb' },
      false,
    ),
  ).toMatchObject({ frete: '0.01', observacoes: 'a\nb' });
});

it('aceita os limites de ORC-35 sem perda de centavos', () => {
  const catalogo = Array.from({ length: 200 }, () =>
    produto(randomUUID(), '999999999.99'),
  );
  const limite = catalogo.map(({ produtoId }) => ({
    produtoId,
    quantidade: 2147483647,
  }));
  const entrada = {
    chaveIdempotencia,
    itens: limite,
    frete: '999999999.99',
    observacoes: 'á'.repeat(2000),
  };
  expect(calcular(comando(entrada, false), catalogo).total).toBe(
    '429496729396705032705.99',
  );
  expect(() =>
    comando(
      { ...entrada, itens: [...limite, { produtoId: a, quantidade: 1 }] },
      false,
    ),
  ).toThrow();
  expect(() =>
    comando(
      { ...entrada, itens: [...limite, { ...limite[0], quantidade: 1 }] },
      false,
    ),
  ).toThrow();
  expect(() =>
    comando({ ...entrada, observacoes: entrada.observacoes + 'a' }, false),
  ).toThrow();
});

it('recusa quantidades inválidas, campos extras e frete fora da faixa', () => {
  const entrada = { chaveIdempotencia, itens: [itens[0]] };
  expect(comando(entrada, false).frete).toBe('0.00');
  for (const frete of [-1, '0.00e1', '-0.01', '999999999.991', '1000000000.00'])
    expect(() => comando({ ...entrada, frete }, false)).toThrow();
  for (const quantidade of [0, -1, '1', 1.5, 2147483648])
    expect(() =>
      comando(
        { chaveIdempotencia, itens: [{ produtoId: a, quantidade }] },
        false,
      ),
    ).toThrow();
  for (const lista of [
    [],
    [{ ...itens[0], precoUnitario: '1.00' }],
    [{ ...itens[0], localId: b }],
  ])
    expect(() => comando({ chaveIdempotencia, itens: lista }, false)).toThrow();
});

it('distingue preservação, remoção e vínculo por ID sem aceitar dados pessoais', () => {
  const base = { chaveIdempotencia, itens, versaoEsperada: 1 };
  expect(comando(base, true).clienteId).toBeUndefined();
  expect(comando({ ...base, clienteId: null }, true).clienteId).toBeNull();
  expect(comando({ ...base, clienteId: a }, true).clienteId).toBe(a);
  expect(() => comando({ ...base, clienteId: '123' }, true)).toThrow();
  expect(() => comando({ ...base, documento: '123' }, true)).toThrow();
});
