import { ApplicationError } from './application-error.js';

export class RevisarAjusteError extends ApplicationError {
  constructor() {
    super('CONFLICT', 'Ajuste acima do subtotal.');
  }
}
