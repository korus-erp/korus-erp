import { Injectable } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { assertGlobalAuthorization } from '../authorization/assert-global-authorization.js';
import { SuperAdminDashboardRepository } from './super-admin-dashboard.repository.js';

@Injectable()
export class SuperAdminDashboardService {
  constructor(private readonly dashboard: SuperAdminDashboardRepository) {}

  async consultar(context: GlobalAuthorizationContext) {
    assertGlobalAuthorization(context);

    return this.dashboard.consultar(context);
  }
}
