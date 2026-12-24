import { comandoCancelamento } from './revisao.js';

it('exige confirmação, versão comercial observada e motivo de 1 a 500 caracteres', () => {
  const dados = {
    chaveIdempotencia: '00000000-0000-4000-8000-000000000001',
    versaoEsperada: 1,
    comercialEsperada: null,
    confirmado: true,
    justificativa: '  Desistência  ',
  };
  expect(comandoCancelamento(dados).justificativa).toBe('Desistência');
  expect(
    comandoCancelamento({
      ...dados,
      comercialEsperada: 1,
      justificativa: 'x'.repeat(500),
    }).comercialEsperada,
  ).toBe(1);
  for (const invalido of [
    { confirmado: false },
    { comercialEsperada: undefined },
    { comercialEsperada: 0 },
    { justificativa: '   ' },
    { justificativa: 'x'.repeat(501) },
    { justificativa: 'a\0b' },
  ])
    expect(() => comandoCancelamento({ ...dados, ...invalido })).toThrow();
});
