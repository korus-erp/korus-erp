import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
} from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { EmpresaDashboardService } from './empresa-dashboard.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/dashboard')
@RequireFilialAccess()
export class EmpresaDashboardController {
  constructor(private readonly dashboard: EmpresaDashboardService) {}

  @Get()
  consultar(@Req() request: AuthorizationRequest, @Query() query: unknown) {
    return this.dashboard.consultar(
      request.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
}

@Controller('empresas/:empresaId/dashboard')
@RequireConsolidatedRead()
export class EmpresaDashboardConsolidadoController {
  constructor(private readonly dashboard: EmpresaDashboardService) {}

  @Get()
  consultar(@Req() request: AuthorizationRequest, @Query() query: unknown) {
    return this.dashboard.consultar(
      request.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
}
