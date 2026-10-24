import { describe, expect, it } from 'vitest';
import {
  cadastroLocal,
  transferenciaLocal,
  hashTransferencia,
} from './local.js';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const outro = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const comando = {
  produtoId: id,
  origemLocalId: id,
  destinoLocalId: outro,
  quantidade: 2,
  chaveIdempotencia: outro,
};
describe('locais: validação de fronteira', () => {
  it('normaliza código e preserva descrições repetíveis', () => {
    expect(
      cadastroLocal({ codigo: ' dep-a ', descricao: ' Depósito ' }),
    ).toEqual({ codigo: 'DEP-A', descricao: 'Depósito' });
    expect(
      cadastroLocal({ codigo: 'OUTRO', descricao: 'Depósito' }).descricao,
    ).toBe('Depósito');
  });
  it.each(['', 'ÁREA', 'A B', 'A/B', 'NAO_ALOCADO', 'x'.repeat(31)])(
    'rejeita código inválido/reservado %s',
    (codigo) => {
      expect(() => cadastroLocal({ codigo, descricao: 'Local' })).toThrow();
    },
  );
  it('não aceita campo oculto para escrever tenant ou estado protegido', () => {
    expect(() =>
      cadastroLocal({ codigo: 'A', descricao: 'A', protegido: true }),
    ).toThrow();
    expect(() =>
      cadastroLocal({ codigo: 'A', descricao: 'A', empresaId: id }),
    ).toThrow();
  });
  it('limita descrições por pontos de código', () => {
    expect(
      cadastroLocal({ codigo: 'A', descricao: '📦'.repeat(120) }).descricao,
    ).toHaveLength(240);
    expect(() =>
      cadastroLocal({ codigo: 'A', descricao: '📦'.repeat(121) }),
    ).toThrow();
  });
  it('valida quantidade, locais distintos e correção justificada', () => {
    for (const quantidade of [0, -1, 1.1, 2147483648, '2'])
      expect(() => transferenciaLocal({ ...comando, quantidade })).toThrow();
    expect(() =>
      transferenciaLocal({ ...comando, destinoLocalId: id }),
    ).toThrow();
    expect(() =>
      transferenciaLocal({ ...comando, movimentoOriginalId: id }),
    ).toThrow();
    expect(() =>
      transferenciaLocal({ ...comando, justificativa: 'Correção' }),
    ).toThrow();
    expect(
      transferenciaLocal({
        ...comando,
        movimentoOriginalId: id,
        justificativa: '  Conferência  ',
      }).justificativa,
    ).toBe('Conferência');
  });
  it('canonicaliza UUIDs e inclui todos os efeitos no hash idempotente', () => {
    const normal = transferenciaLocal(comando);
    expect(hashTransferencia(id, normal)).toBe(
      hashTransferencia(
        id,
        transferenciaLocal({ ...comando, produtoId: id.toUpperCase() }),
      ),
    );
    for (const alteracao of [
      { quantidade: 1 },
      { observacao: 'Nova' },
      { origemLocalId: outro, destinoLocalId: id },
    ])
      expect(hashTransferencia(id, normal)).not.toBe(
        hashTransferencia(id, transferenciaLocal({ ...comando, ...alteracao })),
      );
  });
});
