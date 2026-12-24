import { filtrosOrcamento } from './filtros.js';

it('aceita número comercial e CPF ou CNPJ exato pela pesquisa protegida', () => {
  expect(
    filtrosOrcamento(
      { numero: 'ORC-000123', documento: '529.982.247-25' },
      false,
    ),
  ).toMatchObject({
    numero: 123n,
    documento: { cpf: '52998224725' },
    pagina: 1,
    limite: 20,
  });
  expect(
    filtrosOrcamento({ numero: '123', documento: '11.222.333/0001-81' }, true),
  ).toMatchObject({ numero: 123n, documento: { cnpj: '11222333000181' } });
  for (const filtro of [
    { nome: ' ' },
    { documento: '529' },
    { filialId: 'qualquer' },
    { numero: '9223372036854775808' },
    { validade: '2025-02-29' },
    { estado: 'SUBSTITUIDA' },
  ])
    expect(() => filtrosOrcamento(filtro, false)).toThrow();
});
