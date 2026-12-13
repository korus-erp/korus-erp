import { Cpf } from '../common/cpf.js';

describe('Cpf', () => {
  it('normaliza e aceita CPF válido com máscara', () => {
    expect(Cpf.from('529.982.247-25').value).toBe('52998224725');
  });

  it('normaliza e aceita CPF válido sem máscara', () => {
    expect(Cpf.from('11144477735').value).toBe('11144477735');
  });

  it.each([
    '529.982.247-26',
    '111.444.777-36',
    '12345678901',
    '00000000000',
    '11111111111',
    'valor inválido',
    '5299822472',
  ])('rejeita CPF inválido: %s', (value) => {
    expect(() => Cpf.from(value)).toThrow('CPF inválido.');
  });
});
