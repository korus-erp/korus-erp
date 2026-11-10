import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
} from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { OperacionaisService } from './operacionais.service.js';

@Controller('empresas/:empresaId')
export class OperacionaisController {
  constructor(private readonly service: OperacionaisService) {}

  @Header('Cache-Control', 'no-store')
  @Get('usuarios')
  @RequireConsolidatedRead()
  consolidado(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.service.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Get('filiais/:filialId/usuarios')
  @RequireFilialAccess()
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.service.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Get('filiais/:filialId/usuarios/:id')
  @RequireFilialAccess()
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.service.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Get('filiais/:filialId/usuarios/:id/historico-bloqueios')
  @RequireFilialAccess()
  historico(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    return this.service.historico(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      query,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('filiais/:filialId/usuarios')
  @RequireFilialAccess()
  criar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.service.criar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Patch('filiais/:filialId/usuarios/:id')
  @RequireFilialAccess()
  editar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.editar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      body,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('filiais/:filialId/usuarios/:id/transferencia')
  @HttpCode(200)
  @RequireFilialAccess()
  transferir(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.transferir(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      body,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('filiais/:filialId/usuarios/:id/bloquear')
  @HttpCode(200)
  @RequireFilialAccess()
  bloquear(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.bloquear(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      body,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('filiais/:filialId/usuarios/:id/desbloquear')
  @HttpCode(200)
  @RequireFilialAccess()
  desbloquear(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.desbloquear(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      body,
    );
  }
  @Header('Cache-Control', 'no-store')
  @Post('filiais/:filialId/usuarios/:id/convite')
  @HttpCode(202)
  @RequireFilialAccess()
  solicitarConvite(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.service.solicitarConvite(
      req.authorizationContext as TenantAuthorizationContext,
      id,
    );
  }
}
