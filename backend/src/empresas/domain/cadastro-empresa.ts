import { ApplicationError } from '../../common/errors/application-error.js';
import { Cnpj } from './cnpj.js';

type CadastroInicialInput = {
  razaoSocial: unknown;
  nomeFantasia: unknown;
  cnpj: unknown;
  primeiraFilial: {
    nome: unknown;
    cnpj: unknown;
    endereco: unknown;
    contato: unknown;
  };
};

function campoObrigatorio(
  value: unknown,
  entidade: 'empresa' | 'filial',
): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ApplicationError(
      'VALIDATION',
      `Campos obrigatórios da ${entidade} não podem ser vazios.`,
    );
  }
  return value.trim();
}

/** Shared cadastral invariants; HTTP rejects extra fields before entering here. */
export function normalizarCadastroEmpresa(input: CadastroInicialInput) {
  const empresa = {
    razaoSocial: campoObrigatorio(input.razaoSocial, 'empresa'),
    nomeFantasia: campoObrigatorio(input.nomeFantasia, 'empresa'),
    cnpj: Cnpj.from(campoObrigatorio(input.cnpj, 'empresa')).value,
  };
  const primeiraFilial = {
    nome: campoObrigatorio(input.primeiraFilial.nome, 'filial'),
    cnpj: Cnpj.from(campoObrigatorio(input.primeiraFilial.cnpj, 'filial')),
    endereco: campoObrigatorio(input.primeiraFilial.endereco, 'filial'),
    contato: campoObrigatorio(input.primeiraFilial.contato, 'filial'),
  };
  if (empresa.cnpj.slice(0, 8) !== primeiraFilial.cnpj.value.slice(0, 8)) {
    throw new ApplicationError(
      'VALIDATION',
      'A filial deve preservar a raiz do CNPJ da empresa.',
    );
  }
  return { empresa, primeiraFilial };
}
