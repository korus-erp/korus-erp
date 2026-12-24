import { referencia } from './precos.js';
import {
  formalizar,
  comandoEmissao,
  janelaValidade,
  validarValidade,
  situacao,
} from './emissao.js';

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

it('revisão mais curta conserva o prazo autorizado do preço histórico', () => {
  const agora = new Date('2026-12-24T12:00:00Z');
  const produtoId = '00000000-0000-4000-8000-000000000001';
  const autorizadoAte = validarValidade('2026-12-31', agora);
  const anterior = {
    produtoId,
    nome: 'Mesa',
    precoUnitario: '50.00',
    capturadoEm: agora,
    autorizadoAte,
    quantidade: 1,
    total: '50.00',
  };
  const vigente = { ...anterior, precoUnitario: '60.00', atributos: [] };
  const detalhe = {
    id: produtoId,
    numero: 'ORC-000001',
    versao: 2,
    vendedor: 'Ana',
    clienteId: null,
    criadoEm: agora,
    estado: 'RASCUNHO',
    podeCancelar: true,
    frete: '0.00',
    subtotal: '50.00',
    total: '50.00',
    observacoes: null,
    itens: [anterior],
  };
  const emitir = (validade: string) =>
    formalizar(
      detalhe,
      comandoEmissao({
        chaveIdempotencia: produtoId,
        versaoEsperada: 2,
        validade,
        itens: [
          {
            produtoId,
            escolhaPreco: 'ANTERIOR',
            referencia: referencia(vigente),
          },
        ],
      }),
      [vigente],
      agora,
      false,
    );
  expect(emitir('2026-12-25').itens[0]).toMatchObject({
    autorizadoAte,
    precoUnitario: '50.00',
  });
  expect(() => emitir('2027-01-01')).toThrow();
});
