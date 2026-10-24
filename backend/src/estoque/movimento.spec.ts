import { describe, expect, it } from 'vitest';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  calcularDisponivelPosterior,
  hashDoComando,
  normalizarComando,
} from './movimento.js';

const PRODUTO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHAVE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OPERACAO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FILIAL = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function entrada(extra: Record<string, unknown> = {}) {
  return {
    tipo: 'ENTRADA',
    produtoId: PRODUTO,
    classificacao: 'PROPRIO_LOJA',
    localId: FILIAL,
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

  it('canonicaliza todos os UUIDs do comando em minúsculas', () => {
    const comando = normalizarComando(
      entrada({
        produtoId: PRODUTO.toUpperCase(),
        chaveIdempotencia: CHAVE.toUpperCase(),
        operacaoVinculadaId: OPERACAO.toUpperCase(),
      }),
    );

    expect(comando).toMatchObject({
      produtoId: PRODUTO,
      chaveIdempotencia: CHAVE,
      operacaoVinculadaId: OPERACAO,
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
        localId: FILIAL,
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
        localId: FILIAL,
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
        localId: FILIAL,
        quantidade: 1,
        chaveIdempotencia: CHAVE,
      }),
    ).toThrow(ApplicationError);

    const comando = normalizarComando({
      tipo: 'AJUSTE',
      sentido: 'REDUCAO',
      produtoId: PRODUTO,
      classificacao: 'PROPRIO_LOJA',
      localId: FILIAL,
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
    expect(() => normalizarComando(entrada({ produtoId: 'produto' }))).toThrow(
      ApplicationError,
    );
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
    expect(() =>
      normalizarComando(entrada({ custoUnitario: '1.999' })),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarComando({
        tipo: 'SAIDA',
        produtoId: PRODUTO,
        classificacao: 'PROPRIO_LOJA',
        localId: FILIAL,
        quantidade: 1,
        destino: 'Descarte',
        custoUnitario: '10.00',
        chaveIdempotencia: CHAVE,
      }),
    ).toThrow(ApplicationError);
    expect(() => normalizarComando(entrada({ sentido: 'REDUCAO' }))).toThrow(
      ApplicationError,
    );
  });

  it('exige origem na entrada e destino na saída', () => {
    expect(() => normalizarComando(entrada({ origem: undefined }))).toThrow(
      ApplicationError,
    );
    expect(() =>
      normalizarComando({
        tipo: 'SAIDA',
        produtoId: PRODUTO,
        classificacao: 'PROPRIO_LOJA',
        localId: FILIAL,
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
        localId: FILIAL,
        custoUnitario: '1200.50',
      }),
    );
    expect(primeiro).toBe(segundo);
    expect(primeiro).toMatch(/^[0-9a-f]{64}$/);
  });

  it('é estável para UUIDs equivalentes com casing diferente', () => {
    const primeiro = hashDoComando(
      FILIAL,
      normalizarComando(entrada({ operacaoVinculadaId: OPERACAO })),
    );
    const segundo = hashDoComando(
      FILIAL.toUpperCase(),
      normalizarComando(
        entrada({
          produtoId: PRODUTO.toUpperCase(),
          chaveIdempotencia: CHAVE.toUpperCase(),
          operacaoVinculadaId: OPERACAO.toUpperCase(),
        }),
      ),
    );

    expect(segundo).toBe(primeiro);
  });

  it('muda quando o conteúdo ou a filial muda', () => {
    const base = normalizarComando(entrada());
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando(FILIAL, { ...base, quantidade: 4 }),
    );
    expect(hashDoComando(FILIAL, base)).not.toBe(
      hashDoComando('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', base),
    );
  });
});

describe('calcularDisponivelPosterior', () => {
  it('soma ou subtrai conforme o sentido', () => {
    expect(calcularDisponivelPosterior(5, normalizarComando(entrada()))).toBe(
      8,
    );
    expect(
      calcularDisponivelPosterior(
        5,
        normalizarComando({
          tipo: 'SAIDA',
          produtoId: PRODUTO,
          classificacao: 'PROPRIO_LOJA',
          localId: FILIAL,
          quantidade: 2,
          destino: 'Descarte',
          chaveIdempotencia: CHAVE,
        }),
      ),
    ).toBe(3);
  });
});
