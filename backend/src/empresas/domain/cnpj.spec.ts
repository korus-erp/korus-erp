import { Cnpj } from './cnpj.js';

describe('Cnpj', () => {
  it('normaliza e aceita CNPJ numérico válido', () => {
    expect(Cnpj.from('11.222.333/0001-81').value).toBe('11222333000181');
  });

  it('normaliza e aceita CNPJ alfanumérico válido', () => {
    expect(Cnpj.from('00.000.000/E08G-12').value).toBe('00000000E08G12');
  });

  it.each([
    '11.222.333/0001-82',
    '00.000.000/E08G-13',
    '00000000000000',
    'valor inválido',
  ])('rejeita CNPJ inválido: %s', (value) => {
    expect(() => Cnpj.from(value)).toThrow('CNPJ inválido.');
  });
});
