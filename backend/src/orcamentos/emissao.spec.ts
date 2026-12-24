import { janelaValidade, validarValidade, situacao } from './emissao.js';

it('conta dias civis em Brasília e vence na virada local', () => {
  const agora = new Date('2026-12-25T02:59:59.999Z');
  expect(janelaValidade(agora)).toEqual({
    minima: '2026-12-24',
    sugerida: '2026-12-31',
    maxima: '2027-03-24',
  });
  expect(validarValidade('2026-12-24', agora)).toEqual(agora);
  expect(validarValidade('2027-03-24', agora).toISOString()).toBe(
    '2027-03-25T02:59:59.999Z',
  );
  const fim = validarValidade('2026-12-31', agora);
  expect(situacao(fim, new Date('2027-01-01T02:59:59.999Z'))).toBe('EMITIDO');
  expect(situacao(fim, new Date('2027-01-01T03:00:00Z'))).toBe('EXPIRADO');
  for (const data of ['2026-12-23', '2027-03-25', '2027-02-29', '']) {
    expect(() => validarValidade(data, agora)).toThrow();
  }
});
