import { Injectable } from '@nestjs/common';
import { ApplicationError } from '../common/errors/application-error.js';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from './authorization-context.js';
import { FilialContextRepository } from './filial-context.repository.js';

@Injectable()
export class FilialContextService {
  constructor(private readonly filiais: FilialContextRepository) {}
  listar(context: TenantAuthorizationContext) {
    return this.filiais.listar(context);
  }
  async selecionar(context: FilialAuthorizationContext) {
    // Revalidate in the authorized transaction, including changes after the guards.
    const filiais = await this.filiais.listar(context);
    if (!filiais.some((filial) => filial.id === context.filialId))
      throw new ApplicationError(
        'AUTHORIZATION',
        'Filial fora do escopo autorizado.',
      );
    return context;
  }
}
