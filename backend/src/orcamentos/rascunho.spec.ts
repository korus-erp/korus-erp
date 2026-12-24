import { randomUUID } from 'node:crypto';
import { calcular, comando, paginacao } from './rascunho.js';
import { referencia, resolverPreco } from './precos.js';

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

it('preserva a captura até o fim do sétimo dia e exige exceção depois', () => {
  const capturadoEm = new Date('2026-12-24T15:00:00Z');
  const anterior = { ...produto(a, '100.00'), capturadoEm };
  const vigente = { ...produto(a, '120.00'), capturadoEm };
  const entrada = {
    chaveIdempotencia,
    versaoEsperada: 1,
    itens: [
      {
        ...itens[0],
        referencia: referencia(vigente),
        escolhaPreco: 'ANTERIOR',
      },
    ],
  };
  const resolver = (
    agora: string,
    administrador = false,
    justificativa?: string,
  ) =>
    calcular(
      comando({ ...entrada, justificativaPreco: justificativa }, true),
      [vigente],
      [anterior],
      {
        etapa: 'RASCUNHO',
        agora: new Date(agora),
        administrador,
      },
    );
  expect(resolver('2026-12-31T15:00:00.000Z').itens[0]).toMatchObject({
    precoUnitario: '100.00',
    capturadoEm,
  });
  expect(() => resolver('2026-12-31T15:00:00.001Z')).toThrow();
  expect(() => resolver('2026-12-31T15:00:00.001Z', true)).toThrow();
  expect(
    resolver('2026-12-31T15:00:00.001Z', true, 'Oferta negociada').excecoes,
  ).toMatchObject([{ produtoId: a, justificativa: 'Oferta negociada' }]);
});

it('mantém o prazo original em revisões sucessivas até uma extensão justificada ou um preço vigente', () => {
  const capturadoEm = new Date('2026-12-24T15:00:00Z');
  const anterior = { ...produto(a, '100.00'), capturadoEm };
  const agora = new Date('2026-12-25T12:00:00Z');
  const vigente = { ...produto(a, '120.00'), capturadoEm: agora };
  const escolha = {
    escolhaPreco: 'ANTERIOR' as const,
    referencia: referencia(vigente),
  };
  const prazoOriginal = new Date('2027-01-24T02:59:59.999Z');
  const inicial = resolverPreco(escolha, vigente, anterior, {
    etapa: 'EMISSAO',
    agora,
    validadeAte: prazoOriginal,
    administrador: false,
  });
  expect(inicial).toMatchObject({
    produto: anterior,
    autorizadoAte: prazoOriginal,
  });
  const emitirRevisao = (
    validadeAte: Date,
    snapshot = inicial,
    administrador = false,
    justificativa?: string,
  ) =>
    resolverPreco(
      escolha,
      vigente,
      { ...snapshot.produto, autorizadoAte: snapshot.autorizadoAte },
      {
        etapa: 'REVISAO',
        agora: new Date('2027-01-03T12:00:00Z'),
        validadeAte,
        administrador,
        justificativa,
      },
    );
  const reduzida = emitirRevisao(new Date('2027-01-08T02:59:59.999Z'));
  expect(reduzida.autorizadoAte).toBe(prazoOriginal);
  expect(emitirRevisao(prazoOriginal, reduzida).autorizadoAte).toBe(
    prazoOriginal,
  );
  const extensao = new Date('2027-02-01T02:59:59.999Z');
  expect(() => emitirRevisao(extensao, reduzida)).toThrow();
  expect(() => emitirRevisao(extensao, reduzida, true)).toThrow();
  expect(() => emitirRevisao(extensao, reduzida, true, ' '.repeat(3))).toThrow(
    /1 a 500 caracteres/,
  );
  expect(() =>
    emitirRevisao(extensao, reduzida, true, 'a'.repeat(501)),
  ).toThrow(/1 a 500 caracteres/);
  expect(() =>
    resolverPreco(escolha, vigente, anterior, {
      etapa: 'REVISAO',
      agora,
      validadeAte: extensao,
      administrador: false,
    }),
  ).toThrow(/prazo autorizado/);
  expect(
    emitirRevisao(extensao, reduzida, true, 'Condição renegociada'),
  ).toMatchObject({
    produto: anterior,
    autorizadoAte: extensao,
    excecao: { justificativa: 'Condição renegociada' },
  });
  expect(
    resolverPreco(
      { referencia: referencia(vigente) },
      vigente,
      {
        ...anterior,
        autorizadoAte: prazoOriginal,
      },
      { etapa: 'REVISAO', agora, validadeAte: extensao, administrador: false },
    ),
  ).toMatchObject({ produto: vigente, autorizadoAte: extensao });
});

it('exige referência vigente na emissão e orienta a substituir o produto excluído', () => {
  const anterior = produto(a, '100.00');
  const vigente = produto(a, '120.00');
  const emissao = {
    etapa: 'EMISSAO' as const,
    agora: new Date(),
    validadeAte: new Date(),
    administrador: true,
  };
  expect(() =>
    resolverPreco(
      { referencia: referencia(anterior) },
      vigente,
      anterior,
      emissao,
    ),
  ).toThrow('Confira novamente os preços do catálogo.');
  expect(() => resolverPreco({}, vigente, anterior, emissao)).toThrow();
  expect(() => resolverPreco({}, undefined, anterior, emissao)).toThrow(
    'Remova ou substitua os produtos excluídos',
  );
  expect(() =>
    resolverPreco(
      {
        escolhaPreco: 'ANTERIOR',
        referencia: referencia(vigente),
      },
      vigente,
      undefined,
      emissao,
    ),
  ).toThrow('Produto novo usa o preço vigente');
});
