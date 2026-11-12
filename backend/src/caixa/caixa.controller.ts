import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  RequireFilialAccess,
  RequireProfiles,
} from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { CaixaService } from './caixa.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/caixas')
@RequireFilialAccess()
export class CaixaController {
  constructor(private readonly caixas: CaixaService) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  @RequireProfiles('ADMINISTRADOR')
  abrir(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.caixas.abrir(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  listarAbertos(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.caixas.listarAbertos(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @Get(':caixaId')
  @Header('Cache-Control', 'no-store')
  @RequireProfiles('ADMINISTRADOR')
  consultar(
    @Req() req: AuthorizationRequest,
    @Param('caixaId') caixaId: string,
  ) {
    return this.caixas.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      caixaId,
    );
  }

  @Post(':caixaId/fundos')
  @Header('Cache-Control', 'no-store')
  @RequireProfiles('ADMINISTRADOR')
  registrarFundo(
    @Req() req: AuthorizationRequest,
    @Param('caixaId') caixaId: string,
    @Body() body: unknown,
  ) {
    return this.caixas.registrarFundo(
      req.authorizationContext as TenantAuthorizationContext,
      caixaId,
      body,
    );
  }

  @Post(':caixaId/sangrias')
  @Header('Cache-Control', 'no-store')
  @RequireProfiles('ADMINISTRADOR')
  registrarSangria(
    @Req() req: AuthorizationRequest,
    @Param('caixaId') caixaId: string,
    @Body() body: unknown,
  ) {
    return this.caixas.registrarSangria(
      req.authorizationContext as TenantAuthorizationContext,
      caixaId,
      body,
    );
  }

  @Post(':caixaId/fechamento')
  @Header('Cache-Control', 'no-store')
  @RequireProfiles('ADMINISTRADOR')
  fechar(
    @Req() req: AuthorizationRequest,
    @Param('caixaId') caixaId: string,
    @Body() body: unknown,
  ) {
    return this.caixas.fechar(
      req.authorizationContext as TenantAuthorizationContext,
      caixaId,
      body,
    );
  }
}
