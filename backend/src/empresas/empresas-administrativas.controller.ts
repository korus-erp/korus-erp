import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { RequireGlobalAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  GlobalAuthorizationContext,
} from '../authorization/authorization-context.js';
import { AdministrarEmpresasService } from './application/administrar-empresas.service.js';
import { ApplicationError } from '../common/errors/application-error.js';

function semQuery(query: Record<string, unknown>): void {
  if (Object.keys(query).length)
    throw new ApplicationError('VALIDATION', 'Parâmetros de consulta inválidos.');
}

@Controller('super-admin/empresas')
@RequireGlobalAccess()
export class EmpresasAdministrativasController {
  constructor(private readonly empresas: AdministrarEmpresasService) {}

  @Post()
  criar(@Req() request: AuthorizationRequest, @Body() body: unknown) {
    return this.empresas.criar(
      request.authorizationContext as GlobalAuthorizationContext,
      body,
    );
  }
  @Get()
  listar(@Req() request: AuthorizationRequest, @Query() query: unknown) {
    return this.empresas.listar(
      request.authorizationContext as GlobalAuthorizationContext,
      query,
    );
  }
  @Get(':id')
  consultar(@Req() request: AuthorizationRequest, @Param('id') id: string) {
    return this.empresas.consultar(
      request.authorizationContext as GlobalAuthorizationContext,
      id,
    );
  }
  @Patch(':id')
  editar(
    @Req() request: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.empresas.editar(
      request.authorizationContext as GlobalAuthorizationContext,
      id,
      body,
    );
  }
  @Post(':id/bloquear')
  bloquear(@Req() request: AuthorizationRequest, @Param('id') id: string,
    @Body() body: unknown, @Query() query: Record<string, unknown>) {
    semQuery(query);
    return this.empresas.bloquear(
      request.authorizationContext as GlobalAuthorizationContext,
      id,
      body,
    );
  }
  @Post(':id/desbloquear')
  desbloquear(@Req() request: AuthorizationRequest, @Param('id') id: string,
    @Body() body: unknown, @Query() query: Record<string, unknown>) {
    semQuery(query);
    return this.empresas.desbloquear(
      request.authorizationContext as GlobalAuthorizationContext,
      id,
      body,
    );
  }
}
