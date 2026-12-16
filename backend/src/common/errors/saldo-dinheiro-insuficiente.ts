import { ApplicationError } from './application-error.js';

export class SaldoDinheiroInsuficienteError extends ApplicationError {
  constructor() {
    super('CONFLICT', 'Saldo em dinheiro insuficiente.');
  }
}
