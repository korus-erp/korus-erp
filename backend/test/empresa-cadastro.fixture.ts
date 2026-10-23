import { randomBytes } from 'node:crypto';

/** Cadastral data for disposable databases only, never application defaults. */
export function cadastroEmpresaParaTeste(cnpj = '11222333000181') {
  return {
    razaoSocial: 'Empresa de Teste Ltda',
    nomeFantasia: 'Empresa de Teste',
    cnpj,
  };
}

/** Direct database fixtures only need the schema format; public APIs validate check digits. */
export function cadastroPersistidoParaTeste() {
  return cadastroEmpresaParaTeste(
    `${randomBytes(6).toString('hex').toUpperCase()}00`,
  );
}
