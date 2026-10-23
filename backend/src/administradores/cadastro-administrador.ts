import { ApplicationError } from '../common/errors/application-error.js';
import type { CadastroAdministrador } from './administradores.repository.js';

export function validarCadastroAdministrador(
  input: unknown,
): CadastroAdministrador {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !['nome', 'email'].includes(key))
  ) {
    throw new ApplicationError(
      'VALIDATION',
      'Cadastro de administrador inválido.',
    );
  }
  const { nome, email } = input as Record<string, unknown>;
  if (
    typeof nome !== 'string' ||
    !nome.trim() ||
    nome.trim().length > 200 ||
    typeof email !== 'string' ||
    email.length > 254 ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email.trim())
  ) {
    throw new ApplicationError('VALIDATION', 'Nome ou e-mail inválido.');
  }
  // Match the existing identity convention: trim, preserve case.
  return { nome: nome.trim(), email: email.trim() };
}
