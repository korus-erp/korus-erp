import { ApplicationError } from '../common/errors/application-error.js';

const PESOS_PRIMEIRO = [10, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_SEGUNDO = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];

function calcularDigito(base: string, pesos: number[]): number {
  let soma = 0;
  for (let indice = 0; indice < base.length; indice += 1) {
    soma += (base.charCodeAt(indice) - 48) * pesos[indice];
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** CPF do cliente da OS: 11 dígitos normalizados, com dígitos verificadores. */
export class Cpf {
  private constructor(readonly value: string) {}

  static from(rawValue: string): Cpf {
    const value = rawValue.trim().replace(/[.\-\s]/g, '');
    if (!/^\d{11}$/.test(value) || new Set(value).size === 1) {
      throw new ApplicationError('VALIDATION', 'CPF inválido.');
    }
    const base = value.slice(0, 9);
    const primeiroDigito = calcularDigito(base, PESOS_PRIMEIRO);
    const segundoDigito = calcularDigito(
      `${base}${primeiroDigito}`,
      PESOS_SEGUNDO,
    );
    if (value.slice(9) !== `${primeiroDigito}${segundoDigito}`) {
      throw new ApplicationError('VALIDATION', 'CPF inválido.');
    }
    return new Cpf(value);
  }
}
