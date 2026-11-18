import { ApplicationError } from '../../common/errors/application-error.js';
export type CadastroIdentidade = { nome: string; email: string };

export function validarCadastroIdentidade(input: unknown): CadastroIdentidade {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !['nome', 'email'].includes(key))
  ) {
    throw new ApplicationError('VALIDATION', 'Cadastro de usuário inválido.');
  }
  const { nome, email } = input as Record<string, unknown>;
  return {
    nome: validarNomeIdentidade(nome),
    email: validarEmailIdentidade(email),
  };
}

export function validarNomeIdentidade(nome: unknown): string {
  if (typeof nome !== 'string' || !nome.trim() || nome.trim().length > 200)
    throw new ApplicationError('VALIDATION', 'Nome ou e-mail inválido.');
  return nome.trim();
}

export function validarEmailIdentidade(email: unknown): string {
  if (
    typeof email !== 'string' ||
    email.length > 254 ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email.trim())
  )
    throw new ApplicationError('VALIDATION', 'Nome ou e-mail inválido.');
  return email.trim();
}
