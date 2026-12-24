import { describe, expect, it } from 'vitest';
import {
  entradaConversao,
  conferirDistribuicao,
  entradaConferencia,
} from './conferencia.js';

describe('Conferência integral', () => {
  const produtoId = '00000000-0000-0000-0000-000000000001';
  const localId = '00000000-0000-0000-0000-000000000002';
  const unidade = '00000000-0000-0000-0000-000000000003';
  const linha = {
    produtoId,
    localId,
    quantidade: 2,
    unidades: [unidade, unidade],
  };
  it('exige confirmação e distribuição explícitas, sem aceitar preço ou cliente do navegador', () => {
    const comando = {
      confirmado: true,
      chaveIdempotencia: unidade,
      versaoEsperada: 1,
      comercialEsperada: 1,
      caixaId: localId,
      distribuicao: [linha],
    };
    for (const alterar of [
      { confirmado: false },
      { distribuicao: undefined },
      { distribuicao: [] },
      { precoUnitario: '1.00' },
      { clienteId: unidade },
      { prosseguirSemCliente: 'true' },
    ])
      expect(() => entradaConversao({ ...comando, ...alterar })).toThrow();
    expect(entradaConversao(comando).caixaId).toBe(localId);
  });
  const itens = [
    {
      produtoId,
      quantidade: 2,
      controle: 'UNIDADES',
      locais: [{ localId, disponivel: 2, unidades: [unidade, produtoId] }],
    },
  ];
  it('exige UUIDs distintos e compatíveis e recusa atendimento parcial', () => {
    expect(conferirDistribuicao(itens, [linha])).toBe(false);
    expect(
      conferirDistribuicao(itens, [
        { ...linha, quantidade: 1, unidades: [unidade] },
      ]),
    ).toBe(false);
    expect(
      conferirDistribuicao(itens, [{ ...linha, unidades: [unidade, localId] }]),
    ).toBe(false);
    expect(
      conferirDistribuicao(itens, [
        { ...linha, unidades: [unidade, produtoId] },
      ]),
    ).toBe(true);
  });
  it('não aceita preços nem quantidades fracionárias do navegador', () => {
    const base = {
      versaoEsperada: 1,
      comercialEsperada: 1,
      caixaId: produtoId,
    };
    for (const campo of [{ preco: '1.00' }, { quantidade: 1.5 }]) {
      expect(() =>
        entradaConferencia({ ...base, distribuicao: [{ ...linha, ...campo }] }),
      ).toThrow();
    }
  });
});
