import { exigirVigencia } from '../estoque/prisma-reservas-venda.js';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { valoresHistoricos } from './prisma-vendas.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  buscaDocumento,
  configurarPrazo,
  editarItem,
  clientePublico,
  filtroVendas,
  hashComando,
  iniciarVenda,
  vincularCliente,
} from './venda.js';

describe('Contratos de venda', () => {
  it('MVP-16 exige prazo estritamente futuro e preserva carrinho nunca reservado', () => {
    const agora = new Date();
    expect(() => exigirVigencia(null, agora)).not.toThrow();
    expect(() => exigirVigencia(agora, agora)).toThrow(ApplicationError);
    expect(() =>
      exigirVigencia(new Date(agora.getTime() + 1), agora),
    ).not.toThrow();
  });
  it.each([4, 121, 5.1, '15', null])(
    'MVP-16 rejeita prazo inválido %s',
    (prazoReservaMinutos) => {
      expect(() =>
        configurarPrazo({
          escopo: 'EMPRESA',
          prazoReservaMinutos,
          versaoEsperada: 0,
          chaveIdempotencia: randomUUID(),
        }),
      ).toThrow(ApplicationError);
    },
  );
  it('MVP-16 normaliza UUIDs antes do hash e rejeita unidade repetida', () => {
    const unidadesIds = [randomUUID(), randomUUID()];
    const item = {
      produtoId: randomUUID(),
      localId: randomUUID(),
      quantidade: 2,
      unidadesIds,
      versaoEsperada: 1,
      chaveIdempotencia: randomUUID(),
    };
    const id = randomUUID();
    expect(hashComando(editarItem(id, item))).toBe(
      hashComando(
        editarItem(id, { ...item, unidadesIds: [...unidadesIds].reverse() }),
      ),
    );
    expect(() =>
      editarItem(id, {
        ...item,
        unidadesIds: [unidadesIds[0], unidadesIds[0]],
      }),
    ).toThrow(ApplicationError);
  });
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

  it('normaliza CNPJ alfanumérico sem mudar o contrato legado de CPF', () => {
    const { cpf, ...controle } = comando;
    const cnpj = '12.abc.345/01de-35';
    expect(buscaDocumento({ documento: cnpj })).toEqual({ cnpj: '12ABC34501DE35' });
    expect(() => buscaDocumento({ documento: '12ABC34501DE36' })).toThrow(ApplicationError);
    expect(hashComando(vincularCliente(id, { ...controle, documento: cpf })))
      .toBe(hashComando(vincularCliente(id, comando)));
    expect(vincularCliente(id, { ...controle, documento: null }).cliente).toBeNull();
    expect(() => vincularCliente(id, { ...controle, documento: null, nome: 'Ana' }))
      .toThrow(ApplicationError);
  });

  it.each([
    '00000000000',
    '11111111111',
    '52998224724',
    '5299822472',
    '529.9822.47-25',
    52998224725,
    null,
  ])('recusa CPF inválido %s', (cpf) => {
    expect(() => buscaDocumento({ cpf })).toThrow(ApplicationError);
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
    ).toEqual({ id, cpf: '529.982.247-25', nome: null, telefone: null });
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

  it('preserva os limites UTC enviados pelo navegador para um dia local', () => {
    const filtro = filtroVendas({
      inicioEm: '2026-12-16T03:00:00.000Z',
      fimAntesDe: '2026-12-17T03:00:00.000Z',
    });
    expect(filtro.inicio?.toISOString()).toBe('2026-12-16T03:00:00.000Z');
    expect(filtro.fim?.toISOString()).toBe('2026-12-17T03:00:00.000Z');
    expect(filtroVendas({ inicio: '2026-12-16', fim: '2026-12-16' }).fim?.toISOString())
      .toBe('2026-12-17T00:00:00.000Z');
  });

  it.each([
    { estado: 'RESERVADA' },
    { inicioEm: '2026-02-29T03:00:00.000Z' },
    { inicioEm: '2026-12-16T03:00:00.000Z', fimAntesDe: '2026-12-16T03:00:00.000Z' },
    { inicio: '2026-12-16', fimAntesDe: '2026-12-17T03:00:00.000Z' },
    { inicio: '2026-02-29' },
    { inicio: '2026-01-02', fim: '2026-01-01' },
    { limite: '101' },
    { pagina: '0' },
  ])('valida período, estado e paginação', (filtro) => {
    expect(() => filtroVendas(filtro)).toThrow(ApplicationError);
  });
});
