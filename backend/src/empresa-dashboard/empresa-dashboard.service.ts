import { Injectable } from '@nestjs/common';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { EmpresaDashboardRepository } from './empresa-dashboard.repository.js';

@Injectable()
export class EmpresaDashboardService {
  constructor(private readonly repository: EmpresaDashboardRepository) {}

  consultar(context: TenantAuthorizationContext, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new ApplicationError('VALIDATION', 'Período inválido.');
    }
    const query = input as Record<string, unknown>;
    if (
      Object.keys(query).some((key) => key !== 'dias') ||
      (query.dias !== undefined && query.dias !== '7' && query.dias !== '30')
    ) {
      throw new ApplicationError('VALIDATION', 'Período inválido.');
    }
    return this.repository.consultar(context, query.dias === '7' ? 7 : 30);
  }
}
