import { Injectable } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { SuperAdminDashboardRepository } from './super-admin-dashboard.repository.js';

@Injectable()
export class SuperAdminDashboardService {
  constructor(private readonly dashboard: SuperAdminDashboardRepository) {}

  async consultar(context: GlobalAuthorizationContext) {
    if (
      context?.scope !== 'GLOBAL' ||
      context.perfil !== 'SUPER_ADMIN' ||
      context.state?.usuario !== 'ATIVA' ||
      !isValidUuid(context.usuarioId)
    )
      throw new ApplicationError(
        'AUTHORIZATION',
        'Acesso administrativo necessário.',
      );

    return {
      ...(await this.dashboard.consultar(context)),
      convitesPendentes: null,
    };
  }
}