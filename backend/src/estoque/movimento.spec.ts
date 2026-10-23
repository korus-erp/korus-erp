import { describe, expect, it } from 'vitest';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  calcularDisponivelPosterior,
  hashDoComando,
  normalizarComando,
} from './movimento.js';

const PRODUTO = '11111111-1111-4111-8111-111111111111';
const CHAVE = '22222222-2222-4222-8222-222222222222';
const OPERACAO = '33333333-3333-4333-8333-333333333333';
const FILIAL = '44444444-4444-4444-8444-444444444444';

function entrada(extra: Record<string, unknown> = {}) {
  return {
    tipo: 'ENTRADA',
    produtoId: PRODUTO,
    classificacao: 'PROPRIO_LOJA',
    quantidade: 3,
    custoUnitario: '1200.5',
    origem: '  Compra fornecedor  ',
    chaveIdempotencia: CHAVE,
    ...extra,
  };
}

describe('normalizarComando', () => {
  it('normaliza entrada, deriva o sentido e fixa o custo em duas casas', () => {
    const comando = normalizarComando(entrada());
    expect(comando).toMatchObject({
      tipo: 'ENTRADA',
      sentido: 'AUMENTO',
      quantidade: 3,
      custoUnitario: '1200.50',
      origem: 'Compra fornecedor',
      destino: null,
      justificativa: null,
      observacao: null,
      operacaoVinculadaId: null,
    });
  });

  it('aceita saída com destino e rejeita origem', () => {
    const comando = normalizarComando({
      tipo: 'SAIDA',
      produtoId: PRODUTO,
      classificacao: 'PROPRIO_TERCEIRO',
      quantidade: 1,
      destino: 'Descarte',
      chaveIdempotencia: CHAVE,
    });
    expect(comando.sentido).toBe('REDUCAO');
    expect(comando.destino).toBe('Descarte');

    expect(() =>
      normalizarComando({
        tipo: 'SAIDA',
        produtoId: PRODUTO,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        origem: 'Loja',
        destino: 'Descarte',
        chaveIdempotencia: CHAVE,
      }),
    ).toThrow(ApplicationError);
  });

  it('exige sentido e justificativa no ajuste', () => {
    expect(() =>
      normalizarComando({
        tipo: 'AJUSTE',
        produtoId: PRODUTO,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        chaveIdempotencia: CHAVE,
      }),
    ).toThrow(ApplicationError);

    expect(() =>
      normalizarComando({
        tipo: 'AJUSTE',
        sentido: 'REDUCAO',
        produtoId: PRODUTO,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        chaveIdempotencia: CHAVE,
      }),
    ).toThrow(ApplicationError);

    const comando = normalizarComando({
      tipo: 'AJUSTE',
      sentido: 'REDUCAO',
      produtoId: PRODUTO,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 1,
      justificativa: 'Inventário',
      chaveIdempotencia: CHAVE,
      operacaoVinculadaId: OPERACAO,
    });
    expect(comando.sentido).toBe('REDUCAO');
    expect(comando.operacaoVinculadaId).toBe(OPERACAO);
  });

  it('rejeita quantidade inválida, campos desconhecidos e UUID inválido', () => {
    for (const quantidade of [0, -1, 1.5, '3', 2_147_483_648]) {
      expect(() => normalizarComando(entrada({ quantidade }))).toThrow(
        ApplicationError,
      );
    }
    expect(() =>
      normalizarComando(entrada({ campoDesconhecido: true })),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarComando(entrada({ produtoId: 'produto' })),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarComando(entrada({ chaveIdempotencia: 'chave' })),
    ).toThrow(ApplicationError);
  });

  it('rejeita classificação, tipo, custo e sentido inválidos', () => {
    expect(() =>
      normalizarComando(entrada({ classificacao: 'CLIENTE' })),
    ).toThrow(ApplicationError);
    expect(() => normalizarComando(entrada({ tipo: 'TRANSFERENCIA' }))).toThrow(
      ApplicationError,
    );
    expect(() => normalizarComando(entrada({ custoUnitario: '1.999' }))).toThrow(
      ApplicationError,
    );
    expect(() =>
      normalizarComando({
        tipo: 'SAIDA',
        produtoId: PRODUTO,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        destino: 'Descarte',
        custoUnitario: '10.00',
        chaveIdempotencia: CHAVE,
      }),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarComando(entrada({ sentido: 'REDUCAO' })),
    ).toThrow(ApplicationError);
  });

  it('exige origem na entrada e destino na saída', () => {
    expect(() =>
      normalizarComando(entrada({ origem: undefined })),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarComando({
        tipo: 'SAIDA',
        produtoId: PRODUTO,
        classificacao: 'PROPRIO_LOJA',
        quantidade: 1,
        chaveIdempotencia: CHAVE,
      }),
    ).toThrow(ApplicationError);
  });
});

describe('hashDoComando', () => {
  it('é estável para o mesmo conteúdo normalizado', () => {
    const primeiro = hashDoComando(FILIAL, normalizarComando(entrada()));
    const segundo = hashDoComando(
      FILIAL,
      normalizarComando({
        chaveIdempotencia: CHAVE,
        origem: 'Compra fornecedor',
        produtoId: PRODUTO,
        tipo: 'ENTRADA',
        quantidade: 3,
        classificacao: 'PROPRIO_LOJA',
        custoUnitario: '1200.50',
      }),
    );
    expect(primeiro).toBe(segundo);
    expect(primeiro).toMatch(/^[0-9a-f]{64}$/);
  });

  it('muda quando o conteúdo ou a filial muda', () => {
    const base = normalizarComando(entrada());
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(FILIAL, { ...base, quantidade: 4 }),
    );
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando('55555555-5555-4555-8555-555555555555', base),
    );
  });
});

describe('calcularDisponivelPosterior', () => {
  it('soma ou subtrai conforme o sentido', () => {
    expect(
      calcularDisponivelPosterior(5, normalizarComando(entrada())),
    ).toBe(8);
    expect(
      calcularDisponivelPosterior(
        5,
        normalizarComando({
          tipo: 'SAIDA',
          produtoId: PRODUTO,
          classificacao: 'PROPRIO_LOJA',
          quantidade: 2,
          destino: 'Descarte',
          chaveIdempotencia: CHAVE,
        }),
      ),
    ).toBe(3);
  });
});
