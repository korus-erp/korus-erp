import { randomUUID } from 'node:crypto';
import {
  hashCorrecaoPeca, normalizarConferenciaPeca, normalizarEstornoPeca,
} from './peca-correcao.js';

describe('correções de peças da OS', () => {
  const estorno = () => ({
    chaveIdempotencia: randomUUID(), quantidade: 1, motivo: ' Correção física ',
  });
  const conferencia = () => ({
    chaveIdempotencia: randomUUID(), condicao: 'APTA', quantidade: 1,
    localId: randomUUID(),
  });

  it('normaliza motivo e ordena unidades na identidade idempotente', () => {
    const ids = [randomUUID(), randomUUID()];
    const comando = normalizarEstornoPeca({ ...estorno(), quantidade: 2, unidadesIds: ids });
    expect(comando.motivo).toBe('Correção física');
    expect(comando.unidadesIds).toEqual([...ids].sort());
    const filial = randomUUID();
    const os = randomUUID();
    const uso = randomUUID();
    expect(hashCorrecaoPeca('ESTORNO_PECA_OS', filial, os, uso, comando))
      .not.toBe(hashCorrecaoPeca('ESTORNO_PECA_OS', filial, os, randomUUID(), comando));
  });

  it.each([
    { quantidade: 0 }, { quantidade: 1.5 }, { motivo: ' ' },
    { unidadesIds: [] }, { unidadesIds: [randomUUID(), randomUUID()] },
    { campoExtra: true },
  ])('rejeita estorno inválido %#', (extra) => {
    expect(() => normalizarEstornoPeca({ ...estorno(), ...extra })).toThrow();
  });

  it('exige destino na conferência apta e motivo na inapta', () => {
    expect(() => normalizarConferenciaPeca({ ...conferencia(), localId: undefined })).toThrow();
    expect(() => normalizarConferenciaPeca({
      ...conferencia(), condicao: 'INAPTA', localId: undefined,
    })).toThrow();
    expect(normalizarConferenciaPeca({
      ...conferencia(), condicao: 'INAPTA', localId: undefined,
      observacao: ' Não recuperável ',
    }).observacao).toBe('Não recuperável');
  });
});
