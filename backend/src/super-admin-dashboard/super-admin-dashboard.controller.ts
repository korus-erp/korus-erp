import { Controller, Get, Req } from '@nestjs/common';
import { RequireGlobalAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  GlobalAuthorizationContext,
} from '../authorization/authorization-context.js';
import { SuperAdminDashboardService } from './super-admin-dashboard.service.js';

@Controller('super-admin/dashboard')
@RequireGlobalAccess()
export class SuperAdminDashboardController {
  constructor(private readonly dashboard: SuperAdminDashboardService) {}

  @Get()
  consultar(@Req() request: AuthorizationRequest) {
    return this.dashboard.consultar(
      request.authorizationContext as GlobalAuthorizationContext,
    );
  }
}