import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashToken, normalizarDecisao } from './decisao.js';

describe('contrato de decisão da OS', () => {
  it('exige versão exata, decisão explícita e evidência presencial', () => {
    const base = { chaveIdempotencia: randomUUID(), numeroVersao: 2,
      tipo: 'AUTORIZADA' };
    expect(() => normalizarDecisao(base, true)).toThrow();
    expect(() => normalizarDecisao({ ...base, numeroVersao: 1.5 }, false)).toThrow();
    expect(() => normalizarDecisao({ ...base, tipo: 'AGUARDANDO_DECISAO' }, false)).toThrow();
    expect(normalizarDecisao({ ...base, clienteIdentificacao: ' Cliente ',
      referenciaManifestacao: ' Assinatura no balcão ' }, true))
      .toMatchObject({ clienteIdentificacao: 'Cliente',
        referenciaManifestacao: 'Assinatura no balcão' });
  });

  it('não aceita dados presenciais nem campos extras na decisão por link', () => {
    const base = { chaveIdempotencia: randomUUID(), numeroVersao: 1,
      tipo: 'RECUSADA' };
    expect(() => normalizarDecisao({ ...base, clienteIdentificacao: 'Outra pessoa' }, false))
      .toThrow();
    expect(normalizarDecisao(base, false)).toEqual(base);
  });

  it('valida token opaco sem incluí-lo no erro e devolve somente seu hash', () => {
    const token = randomBytes(32).toString('base64url');
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
    expect(() => hashToken('token-invalido')).toThrow('Link indisponível.');
  });
});
