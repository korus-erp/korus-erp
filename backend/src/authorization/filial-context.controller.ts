import { Controller, Get, Req } from '@nestjs/common';
import type {
  AuthorizationRequest,
  FilialAuthorizationContext,
  ConsolidatedAuthorizationContext,
} from './authorization-context.js';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
} from './authorization.decorators.js';
import { FilialContextService } from './filial-context.service.js';

@Controller('empresas/:empresaId/filiais')
export class FilialContextController {
  constructor(private readonly filiais: FilialContextService) {}
  @Get()
  @RequireConsolidatedRead()
  listar(@Req() request: AuthorizationRequest) {
    return this.filiais.listar(
      request.authorizationContext as ConsolidatedAuthorizationContext,
    );
  }
  @Get(':filialId/contexto')
  @RequireFilialAccess()
  selecionar(@Req() request: AuthorizationRequest) {
    return this.filiais.selecionar(
      request.authorizationContext as FilialAuthorizationContext,
    );
  }
}
