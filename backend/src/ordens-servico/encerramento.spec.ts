import { describe, expect, it } from 'vitest';
import { normalizarConclusao, normalizarRetirada } from './encerramento.js';

const chave = '11111111-1111-4111-8111-111111111111';

describe('comandos de conclusão e retirada', () => {
  it('normaliza textos e vincula a conclusão à versão autorizada informada', () => {
    expect(
      normalizarConclusao({
        chaveIdempotencia: chave,
        numeroVersao: 2,
        resultadoTecnico: '  reparo concluído  ',
        condicaoFinal: '  funcionando  ',
        garantiaPrazoDias: 30,
      }),
    ).toEqual({
      chaveIdempotencia: chave,
      numeroVersao: 2,
      resultadoTecnico: 'reparo concluído',
      condicaoFinal: 'funcionando',
      garantiaPrazoDias: 30,
    });
  });

  it.each([
    {
      chaveIdempotencia: chave,
      numeroVersao: 0,
      resultadoTecnico: 'ok',
      condicaoFinal: 'ok',
    },
    {
      chaveIdempotencia: chave,
      numeroVersao: 1,
      resultadoTecnico: ' ',
      condicaoFinal: 'ok',
    },
    {
      chaveIdempotencia: chave,
      numeroVersao: 1,
      resultadoTecnico: 'ok',
      condicaoFinal: 'ok',
      prazoGarantia: 90,
    },
  ])(
    'rejeita conclusão sem resultado válido ou com política não contratada',
    (comando) => {
      expect(() => normalizarConclusao(comando)).toThrow();
    },
  );

  it('exige recebedor identificado e não aceita data fornecida pelo cliente', () => {
    expect(
      normalizarRetirada({
        chaveIdempotencia: chave,
        recebedorIdentificacao: '  João  ',
      }),
    ).toEqual({ chaveIdempotencia: chave, recebedorIdentificacao: 'João' });
    expect(() =>
      normalizarRetirada({
        chaveIdempotencia: chave,
        recebedorIdentificacao: ' ',
      }),
    ).toThrow();
    expect(() =>
      normalizarRetirada({
        chaveIdempotencia: chave,
        recebedorIdentificacao: 'João',
        entregueEm: '2026-01-01',
      }),
    ).toThrow();
  });

  it('respeita o intervalo INT4 e os limites textuais do módulo', () => {
    const conclusao = {
      chaveIdempotencia: chave,
      numeroVersao: 2_147_483_647,
      resultadoTecnico: 'r'.repeat(2000),
      condicaoFinal: 'c'.repeat(2000),
      garantiaPrazoDias: 90,
    };
    expect(normalizarConclusao(conclusao)).toEqual(conclusao);
    expect(() => normalizarConclusao({ ...conclusao, numeroVersao: 2_147_483_648 })).toThrow();
    expect(() => normalizarConclusao({ ...conclusao, resultadoTecnico: 'r'.repeat(2001) })).toThrow();
    expect(() => normalizarConclusao({ ...conclusao, condicaoFinal: 'c'.repeat(2001) })).toThrow();
    expect(() => normalizarConclusao({ ...conclusao, garantiaPrazoDias: 0 })).toThrow(/Prazo/);
    expect(normalizarRetirada({ chaveIdempotencia: chave,
      recebedorIdentificacao: 'x'.repeat(200) }).recebedorIdentificacao).toHaveLength(200);
    expect(() => normalizarRetirada({ chaveIdempotencia: chave,
      recebedorIdentificacao: 'x'.repeat(201) })).toThrow();
  });
});
