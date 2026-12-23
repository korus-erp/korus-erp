import { describe, expect, it } from 'vitest';
import { cadastrarCliente, editarCliente } from './cliente-dados.js';

const endereco = {
  cep: '01310-100',
  logradouro: ' Avenida Paulista ',
  numero: '12A',
  bairro: ' Bela Vista ',
  cidade: 'São Paulo',
  uf: 'sp',
};

describe('dados do cadastro de cliente', () => {
  it('normaliza o documento e um endereço completo com bairro', () => {
    expect(
      cadastrarCliente({
        documento: '529.982.247-25',
        telefone: '(11) 91234-5678',
        endereco,
      }),
    ).toEqual({
      documento: { cpf: '52998224725' },
      nome: null,
      telefone: '11912345678',
      endereco: {
        cep: '01310100',
        logradouro: 'Avenida Paulista',
        numero: '12A',
        complemento: null,
        bairro: 'Bela Vista',
        cidade: 'São Paulo',
        uf: 'SP',
      },
    });
  });
});

it('distingue campos omitidos dos que o operador quer limpar', () => {
  expect(
    editarCliente({ versaoEsperada: 3, endereco: null, telefone: null }),
  ).toEqual({
    versaoEsperada: 3,
    alteracoes: { endereco: null, telefone: null },
  });
});

it.each(['52998224726', '11111111111', '00000000E08G13'])(
  'rejeita documento inválido %s',
  (documento) => {
    expect(() => cadastrarCliente({ documento })).toThrow();
  },
);

it('aceita CNPJ alfanumérico e endereço com número explicitamente ausente', () => {
  expect(
    cadastrarCliente({
      documento: '00.000.000/e08g-12',
      endereco: { ...endereco, numero: null },
    }),
  ).toMatchObject({
    documento: { cnpj: '00000000E08G12' },
    endereco: { numero: null },
  });
});

it.each([
  { bairro: '' },
  { numero: undefined },
  { uf: 'XX' },
  { logradouro: 'A'.repeat(121) },
])('rejeita um endereço fora do contrato', (alteracao) => {
  expect(() =>
    cadastrarCliente({
      documento: '52998224725',
      endereco: { ...endereco, ...alteracao },
    }),
  ).toThrow();
});
