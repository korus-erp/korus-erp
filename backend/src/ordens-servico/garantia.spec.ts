import { describe, expect, it } from 'vitest';
import { conferirAparelho, vigenciaDaGarantia } from './garantia.js';

describe('garantia individual de OS', () => {
  it('conta a entrega como dia zero e encerra no fim do dia local', () => {
    const entrega = new Date('2026-12-11T02:00:00Z'); // 10/12 em São Paulo.
    expect(vigenciaDaGarantia(entrega, 30, new Date('2027-01-10T02:59:59Z'))).toBe('VIGENTE');
    expect(vigenciaDaGarantia(entrega, 30, new Date('2027-01-10T03:00:00Z'))).toBe('VENCIDA');
    expect(vigenciaDaGarantia(entrega, null, new Date('2027-01-10T03:00:00Z'))).toBe('INDETERMINAVEL');
  });

  it('usa a identificação histórica disponível e rejeita identificadores divergentes', () => {
    const aparelho = { marca: 'Samsung', modelo: 'A15', cor: null, identificadores: [] };
    const serial = { tipo: 'SERIAL' as const, valor: 'Serial-1' };
    const imei = { tipo: 'IMEI' as const, valor: '490154203237518' };
    const original = { ...aparelho, identificadores: [serial, imei] };
    expect(conferirAparelho(original, { ...aparelho, identificadores: [serial] })).toBe(true);
    expect(conferirAparelho(original, { ...aparelho, identificadores: [serial, { ...imei, valor: '356789012345678' }] })).toBe(false);
    expect(conferirAparelho(aparelho, { ...aparelho, marca: 'samsung' })).toBe(true);
    expect(conferirAparelho(aparelho, { ...aparelho, modelo: 'A25' })).toBe(false);
  });
});
