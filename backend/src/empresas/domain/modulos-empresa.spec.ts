import {
  configuracaoModularPublica,
  validarAlteracaoModular,
} from './modulos-empresa.js';

const comando = {
  versaoEsperada: '12',
  alteracoes: [{ codigo: 'CLIENTES', habilitado: false }],
  justificativa: '  Revisão da configuração  ',
};

describe('alteração modular', () => {
  it('normaliza justificativa e mantém a precisão da versão decimal', () => {
    expect(
      validarAlteracaoModular({
        ...comando,
        versaoEsperada: '9007199254740993',
      }),
    ).toEqual({
      versaoEsperada: 9007199254740993n,
      alteracoes: { CLIENTES: false },
      justificativa: 'Revisão da configuração',
    });
  });

  it('aceita a confirmação atual sem justificativa', () => {
    expect(validarAlteracaoModular({
      versaoEsperada: '12',
      alteracoes: comando.alteracoes,
    })).toEqual({
      versaoEsperada: 12n,
      alteracoes: { CLIENTES: false },
      justificativa: null,
    });
  });

  it.each([
    { versaoEsperada: 12 },
    { versaoEsperada: '0' },
    { versaoEsperada: '01' },
    { versaoEsperada: '9223372036854775808' },
    { alteracoes: [] },
    { alteracoes: [{ codigo: 'FUNDACAO', habilitado: false }] },
    { alteracoes: [{ codigo: '__proto__', habilitado: false }] },
    { alteracoes: [{ codigo: 'CLIENTES', habilitado: 'false' }] },
    {
      alteracoes: [
        { codigo: 'CLIENTES', habilitado: false, filialId: 'indevido' },
      ],
    },
    { alteracoes: [comando.alteracoes[0], comando.alteracoes[0]] },
    { justificativa: ' ' },
    { justificativa: 'a\nb' },
    { justificativa: 'a'.repeat(501) },
  ])('rejeita entrada inválida %j', (invalido) => {
    expect(() =>
      validarAlteracaoModular({ ...comando, ...invalido }),
    ).toThrow();
  });

  it('falha de modo fechado diante de catálogo incompleto', () => {
    expect(() =>
      configuracaoModularPublica({ empresaId: 'id', versao: '1', modulos: [] }),
    ).toThrow();
  });
});
