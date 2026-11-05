import { validarCadastroIdentidade } from './cadastro-identidade.js';

describe('cadastro de identidade compartilhado entre administradores e operacionais', () => {
  it('normaliza espaços e preserva a convenção existente de caixa do e-mail', () => {
    expect(
      validarCadastroIdentidade({ nome: ' Ana ', email: ' Ana@empresa.test ' }),
    ).toEqual({ nome: 'Ana', email: 'Ana@empresa.test' });
  });
  it.each([
    null,
    [],
    {},
    { nome: '', email: 'ana@empresa.test' },
    { nome: 'Ana', email: 'invalido' },
    { nome: 'Ana', email: 'ana\r\n@empresa.test' },
    { nome: 'a'.repeat(201), email: 'ana@empresa.test' },
    { nome: 'Ana', email: 'a'.repeat(250) + '@empresa.test' },
    { nome: 'Ana', email: 'ana@empresa.test', perfil: 'ADMINISTRADOR' },
    { nome: 'Ana', email: 'ana@empresa.test', habilitada: true },
  ])(
    'rejeita cadastro inválido sem permitir elevação de privilégios: %j',
    (input) => {
      expect(() => validarCadastroIdentidade(input)).toThrow(
        expect.objectContaining({ category: 'VALIDATION' }),
      );
    },
  );
});
