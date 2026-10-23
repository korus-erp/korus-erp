import { Imei } from './imei.js';

describe('IMEI', () => {
  it('aceita IMEI com Luhn válido e normaliza somente espaços externos', () => {
    expect(Imei.criar(' 490154203237518 ').valor).toBe('490154203237518');
    expect(Imei.criar('000000000000018').valor).toBe('000000000000018');
  });

  it.each([
    '490154203237519',
    '49015420323751',
    '4901542032375180',
    '490154 203237518',
    '49015420323751A',
    '４９０１５４２０３２３７５１８',
    '',
    null,
    490154203237518,
  ])('rejeita formato ou dígito verificador inválido: %s', (entrada) => {
    expect(() => Imei.criar(entrada)).toThrow('IMEI inválido.');
  });
});
