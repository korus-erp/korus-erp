import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { valoresHistoricos } from './prisma-vendas.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  buscaCpf,
  clientePublico,
  filtroVendas,
  hashComando,
  iniciarVenda,
  vincularCliente,
} from './venda.js';

describe('Contratos de venda', () => {
  it('omite custo para operacional e distingue custo ausente de custo zero', () => {
    const preco = new Prisma.Decimal('23.445');
    const zero = { precoCusto: new Prisma.Decimal('0') };
    expect(valoresHistoricos('OPERACIONAL', preco, zero)).toEqual({
      precoUnitario: '23.45',
    });
    expect(valoresHistoricos('ADMINISTRADOR', preco, zero)).toEqual({
      precoUnitario: '23.45',
      precoCusto: '0.00',
    });
    expect(valoresHistoricos('ADMINISTRADOR', preco, null)).toHaveProperty(
      'precoCusto',
      null,
    );
  });

  const id = randomUUID();
  const chaveIdempotencia = randomUUID();
  const comando = { chaveIdempotencia, versaoEsperada: 1, cpf: '52998224725' };

  it.each([
    '00000000000',
    '11111111111',
    '52998224724',
    '5299822472',
    '529.9822.47-25',
    52998224725,
    null,
  ])('recusa CPF inválido %s', (cpf) => {
    expect(() => buscaCpf({ cpf })).toThrow(ApplicationError);
    expect(() => vincularCliente(id, { ...comando, cpf })).toThrow(
      ApplicationError,
    );
  });

  it('normaliza antes do hash e diferencia mudanças de versão e venda', () => {
    const hash = hashComando(vincularCliente(id, comando));
    expect(
      hashComando(
        vincularCliente(id.toUpperCase(), {
          ...comando,
          cpf: '529.982.247-25',
        }),
      ),
    ).toBe(hash);
    expect(
      hashComando(vincularCliente(id, { ...comando, versaoEsperada: 2 })),
    ).not.toBe(hash);
    expect(hashComando(vincularCliente(randomUUID(), comando))).not.toBe(hash);
    expect(
      clientePublico({ id, cpf: comando.cpf, nome: null, telefone: null }),
    ).toEqual({ id, cpf: '***.***.***-25', nome: null, telefone: null });
  });

  it.each([
    'empresaId',
    'filialId',
    'vendedorId',
    'precoVenda',
    'itens',
    'estado',
  ])('recusa %s enviado pelo cliente', (campo) => {
    expect(() =>
      iniciarVenda({ caixaId: id, chaveIdempotencia, [campo]: id }),
    ).toThrow(ApplicationError);
    expect(() => vincularCliente(id, { ...comando, [campo]: id })).toThrow(
      ApplicationError,
    );
  });

  it.each([undefined, 0, 1.5, '1', 2147483648])(
    'exige versão inteira válida %s',
    (versaoEsperada) => {
      expect(() => vincularCliente(id, { ...comando, versaoEsperada })).toThrow(
        ApplicationError,
      );
    },
  );

  it.each([
    { estado: 'RESERVADA' },
    { inicio: '2026-02-29' },
    { inicio: '2026-01-02', fim: '2026-01-01' },
    { limite: '101' },
    { pagina: '0' },
  ])('valida período, estado e paginação', (filtro) => {
    expect(() => filtroVendas(filtro)).toThrow(ApplicationError);
  });
});
