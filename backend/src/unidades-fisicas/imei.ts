import { ApplicationError } from '../common/errors/application-error.js';

export class Imei {
  private constructor(readonly valor: string) {}

  static criar(entrada: unknown): Imei {
    if (typeof entrada !== 'string')
      throw new ApplicationError('VALIDATION', 'IMEI inválido.');
    const valor = entrada.trim();
    if (!/^[0-9]{15}$/.test(valor))
      throw new ApplicationError('VALIDATION', 'IMEI inválido.');
    let soma = 0;
    for (let i = 0; i < valor.length; i++) {
      let digito = Number(valor[i]);
      if (i % 2 === 1) {
        digito *= 2;
        if (digito > 9) digito -= 9;
      }
      soma += digito;
    }
    if (soma % 10 !== 0)
      throw new ApplicationError('VALIDATION', 'IMEI inválido.');
    return new Imei(valor);
  }
}
