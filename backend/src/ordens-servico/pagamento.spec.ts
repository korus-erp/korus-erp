import { randomUUID } from 'node:crypto';
import { hashPagamento, normalizarPagamento } from './pagamento.js';

describe('comando de recebimento da OS', () => {
  const comando = () => ({
    chaveIdempotencia: randomUUID(),
    caixaId: randomUUID(),
    numeroVersao: 1,
    meio: 'PIX',
    valor: '0.1',
  });

  it('normaliza centavos e IDs antes do hash idempotente', () => {
    const body = comando();
    const normalizado = normalizarPagamento(body);
    expect(normalizado.valor).toBe('0.10');
    const filial = randomUUID();
    const os = randomUUID();
    expect(hashPagamento(filial, os, normalizado)).toBe(
      hashPagamento(
        filial,
        os,
        normalizarPagamento({
          ...body,
          caixaId: body.caixaId.toUpperCase(),
          valor: '0.10',
        }),
      ),
    );
    expect(hashPagamento(filial, os, normalizado)).not.toBe(
      hashPagamento(filial, randomUUID(), normalizado),
    );
  });

  it.each(['DINHEIRO', 'PIX', 'CARTAO_DEBITO', 'CARTAO_CREDITO'])(
    'aceita o método aprovado %s',
    (meio) => {
      expect(normalizarPagamento({ ...comando(), meio }).meio).toBe(meio);
    },
  );

  it.each([
    null,
    [],
    {},
    { ...comando(), valor: 1 },
    { ...comando(), valor: '1.001' },
    { ...comando(), valor: '0' },
    { ...comando(), valor: '-1' },
    { ...comando(), meio: 'BOLETO' },
    { ...comando(), numeroVersao: 1.5 },
    { ...comando(), numeroVersao: 0 },
    { ...comando(), caixaId: 'invalido' },
    { ...comando(), atorUsuarioId: randomUUID() },
  ])('rejeita entrada inválida %#', (input) => {
    expect(() => normalizarPagamento(input)).toThrow();
  });
});
