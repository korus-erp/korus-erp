import { Controller, Get, Post, Req } from '@nestjs/common';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
  RequireGlobalAccess,
} from './authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from './authorization-context.js';
import { AuthorizationExampleService } from './authorization-example.service.js';

@Controller('authorization/example')
export class AuthorizationExampleController {
  constructor(private readonly example: AuthorizationExampleService) {}

  @Get('global')
  @RequireGlobalAccess()
  global(@Req() request: AuthorizationRequest) {
    return request.authorizationContext;
  }

  @Get('tenants/:empresaId/branches/:filialId')
  @RequireFilialAccess()
  filialRead(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  @Post('tenants/:empresaId/branches/:filialId')
  @RequireFilialAccess()
  filialWrite(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  @Get('tenants/:empresaId/branches')
  @RequireConsolidatedRead()
  consolidatedRead(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  @Post('tenants/:empresaId/branches')
  @RequireConsolidatedRead()
  consolidatedWrite(@Req() request: AuthorizationRequest) {
    return this.readPersistenceContext(request);
  }

  private readPersistenceContext(request: AuthorizationRequest) {
    return this.example.readPersistenceContext(
      request.authorizationContext as TenantAuthorizationContext,
    );
  }
}
