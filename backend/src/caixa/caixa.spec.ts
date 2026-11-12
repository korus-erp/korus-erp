import { describe, expect, it } from 'vitest';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  hashComando,
  normalizarAbertura,
  normalizarFechamento,
  normalizarMovimento,
  valorMonetario,
} from './caixa.js';

const FILIAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHAVE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('valores monetários de caixa', () => {
  it('normaliza decimais em centavos inteiros sem ponto flutuante', () => {
    expect(valorMonetario('12', 'Valor', false)).toEqual({
      valor: '12.00',
      centavos: 1200n,
    });
    expect(valorMonetario('0.01', 'Valor', false).centavos).toBe(1n);
    expect(valorMonetario('999999999.99', 'Valor', false).centavos).toBe(
      99999999999n,
    );
  });

  it.each(['1.001', '-1.00', '01.00', '1,00', '1000000000.00', 1])(
    'rejeita valor fora do formato exato: %s',
    (value) => {
      expect(() => valorMonetario(value, 'Valor', false)).toThrow(
        ApplicationError,
      );
    },
  );
});

describe('normalizarAbertura', () => {
  it('permite fundo zero e exige motivo para fundo positivo', () => {
    expect(
      normalizarAbertura({
        chaveIdempotencia: CHAVE,
        fundoInicial: '0',
      }),
    ).toEqual({
      chaveIdempotencia: CHAVE,
      fundoInicial: '0.00',
      motivoFundoInicial: null,
    });
    expect(() =>
      normalizarAbertura({
        chaveIdempotencia: CHAVE,
        fundoInicial: '25.50',
      }),
    ).toThrow(ApplicationError);
    expect(
      normalizarAbertura({
        chaveIdempotencia: CHAVE,
        fundoInicial: '25.50',
        motivoFundoInicial: ' Troco inicial ',
      }).motivoFundoInicial,
    ).toBe('Troco inicial');
  });

  it('rejeita motivo sem fundo inicial positivo e campos inesperados', () => {
    expect(() =>
      normalizarAbertura({
        chaveIdempotencia: CHAVE,
        motivoFundoInicial: 'Não aplicável',
      }),
    ).toThrow(ApplicationError);
    expect(() =>
      normalizarAbertura({
        chaveIdempotencia: CHAVE,
        fundoInicial: '0',
        outroCampo: true,
      }),
    ).toThrow(ApplicationError);
  });
});

describe('normalizarMovimento', () => {
  it('exige valor positivo, chave UUID e motivo não vazio', () => {
    expect(
      normalizarMovimento({
        chaveIdempotencia: CHAVE,
        valor: '0.25',
        motivo: 'Ajuste de troco',
      }),
    ).toEqual({
      chaveIdempotencia: CHAVE,
      valor: '0.25',
      motivo: 'Ajuste de troco',
    });
    expect(() =>
      normalizarMovimento({
        chaveIdempotencia: CHAVE,
        valor: '0.00',
        motivo: 'Sangria',
      }),
    ).toThrow(ApplicationError);
  });
});

describe('normalizarFechamento e hashComando', () => {
  const contagens = {
    DINHEIRO: '10.25',
    PIX: '20',
    CARTAO_DEBITO: '0.00',
    CARTAO_CREDITO: '1.50',
  };

  it('exige e normaliza as quatro contagens', () => {
    expect(
      normalizarFechamento({
        chaveIdempotencia: CHAVE,
        contagens,
      }).contagens,
    ).toEqual({
      DINHEIRO: '10.25',
      PIX: '20.00',
      CARTAO_DEBITO: '0.00',
      CARTAO_CREDITO: '1.50',
    });
    expect(() =>
      normalizarFechamento({
        chaveIdempotencia: CHAVE,
        contagens: { DINHEIRO: '1.00' },
      }),
    ).toThrow(ApplicationError);
  });

  it('gera hash estável, sem incluir a chave idempotente', () => {
    const first = normalizarMovimento({
      chaveIdempotencia: CHAVE,
      valor: '1',
      motivo: 'Fundo',
    });
    const second = normalizarMovimento({
      chaveIdempotencia: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      valor: '1.00',
      motivo: 'Fundo',
    });
    expect(hashComando(FILIAL, 'FUNDO', first)).toBe(
      hashComando(FILIAL, 'FUNDO', second),
    );
    expect(hashComando(FILIAL, 'FUNDO', first)).not.toBe(
      hashComando(FILIAL, 'SANGRIA', first),
    );
  });
});
