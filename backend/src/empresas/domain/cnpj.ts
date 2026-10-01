const PRIMEIRO_DIGITO_PESOS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const SEGUNDO_DIGITO_PESOS = [6, ...PRIMEIRO_DIGITO_PESOS];

function calcularDigito(base: string, pesos: number[]): number {
  let soma = 0;
  for (let indice = 0; indice < base.length; indice += 1) {
    soma += (base.charCodeAt(indice) - 48) * pesos[indice];
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export class Cnpj {
  private constructor(readonly value: string) {}

  static from(rawValue: string): Cnpj {
    const value = rawValue
      .trim()
      .toUpperCase()
      .replace(/[.\-/\s]/g, '');

    if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(value) || new Set(value).size === 1) {
      throw new ApplicationError('VALIDATION', 'CNPJ inválido.');
    }

    const base = value.slice(0, 12);
    const primeiroDigito = calcularDigito(base, PRIMEIRO_DIGITO_PESOS);
    const segundoDigito = calcularDigito(
      `${base}${primeiroDigito}`,
      SEGUNDO_DIGITO_PESOS,
    );
    if (value.slice(12) !== `${primeiroDigito}${segundoDigito}`) {
      throw new ApplicationError('VALIDATION', 'CNPJ inválido.');
    }

    return new Cnpj(value);
  }
}
import { ApplicationError } from '../../common/errors/application-error.js';
