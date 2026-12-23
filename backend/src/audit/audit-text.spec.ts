import { minimizeAuditText } from './audit-text.js';

describe('texto de auditoria e histórico', () => {
  it.each([
    'Authorization: Bearer credencial.sintetica-01',
    'AUTHORIZATION = bAsIc\tcredencial.sintetica-01',
    'Authorization: "Bearer credencial.sintetica-01"',
    "Authorization='Bearer credencial.sintetica-01'",
  ])('omite o esquema e o valor de autorização em %s', (authorization) => {
    expect(minimizeAuditText(`Motivo ${authorization}; revisão`)).toBe(
      'Motivo [SEGREDO OMITIDO]; revisão',
    );
  });

  it.each([
    'pessoa@empresa.test',
    '529.982.247-25',
    '52998224725',
    '(11) 99999-9999',
    '+55 11 99999-9999',
    '11999999999',
    '490154203237518',
    'token=privado',
    'senha:privada',
    'cvv=123',
  ])('minimiza %s no texto livre', (value) => {
    expect(minimizeAuditText(`Motivo ${value}; revisão`)).not.toContain(value);
    expect(minimizeAuditText(`Motivo ${value}; revisão`)).toContain('Motivo');
  });

  it.each([
    'Motivo do bloqueio',
    '2026-12-12T10:30:00.000Z',
    '11222333000181',
    '11111111-1111-4111-8111-111111111111',
    'Ator ab123456-1234-4abc-8abc-123456789abc',
    '100.00',
  ])('preserva contexto legítimo %s', (value) => {
    expect(minimizeAuditText(value)).toBe(value);
  });
});
