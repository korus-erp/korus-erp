import { randomUUID } from 'node:crypto';
import { hashDoComando, normalizarUsoPeca } from './peca.js';

describe('comando de uso de peça da OS', () => {
  const comando = (extra: Record<string, unknown> = {}) =>
    ({
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      produtoId: randomUUID(),
      localId: randomUUID(),
      quantidade: 1,
      ...extra,
    }) as {
      chaveIdempotencia: string;
      numeroVersao: number;
      produtoId: string;
      localId: string;
      quantidade: number;
      unidadesIds?: string[];
    };

  it('normaliza UUIDs e ordena unidades antes do hash idempotente', () => {
    const body = comando({
      quantidade: 2,
      unidadesIds: [randomUUID(), randomUUID()],
    });
    const normalizado = normalizarUsoPeca(body);
    const filial = randomUUID();
    const os = randomUUID();
    expect(normalizado.unidadesIds).toEqual(
      [...(body.unidadesIds as string[])]
        .map((id) => id.toLowerCase())
        .sort(),
    );
    expect(hashDoComando(filial, os, normalizado)).toBe(
      hashDoComando(
        filial,
        os,
        normalizarUsoPeca({
          ...body,
          produtoId: body.produtoId.toUpperCase(),
          localId: body.localId.toUpperCase(),
          unidadesIds: [...(body.unidadesIds as string[])].reverse(),
        }),
      ),
    );
  });

  it('distingue OS, filial, produto, local, quantidade e seleção no hash', () => {
    const normalizado = normalizarUsoPeca(comando({ quantidade: 2, unidadesIds: [randomUUID(), randomUUID()] }));
    const filial = randomUUID();
    const os = randomUUID();
    const base = hashDoComando(filial, os, normalizado);
    expect(hashDoComando(filial, randomUUID(), normalizado)).not.toBe(base);
    expect(hashDoComando(randomUUID(), os, normalizado)).not.toBe(base);
    expect(
      hashDoComando(filial, os, {
        ...normalizado,
        produtoId: randomUUID(),
      }),
    ).not.toBe(base);
    expect(
      hashDoComando(filial, os, {
        ...normalizado,
        localId: randomUUID(),
      }),
    ).not.toBe(base);
    expect(
      hashDoComando(filial, os, {
        ...normalizado,
        quantidade: 1,
      }),
    ).not.toBe(base);
    expect(
      hashDoComando(filial, os, {
        ...normalizado,
        unidadesIds: [randomUUID(), randomUUID()],
      }),
    ).not.toBe(base);
  });

  it.each([
    null,
    [],
    {},
    comando({ numeroVersao: 0 }),
    comando({ numeroVersao: 1.5 }),
    comando({ quantidade: 0 }),
    comando({ quantidade: 1.5 }),
    comando({ produtoId: 'invalido' }),
    comando({ localId: 'invalido' }),
    comando({ chaveIdempotencia: 'invalido' }),
    comando({ unidadesIds: [] }),
    comando({ unidadesIds: [randomUUID(), randomUUID()] }),
    comando({ campoDesconhecido: true }),
  ])('rejeita entrada inválida %#', (input) => {
    expect(() => normalizarUsoPeca(input)).toThrow();
  });
});
