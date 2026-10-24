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
import { RequireFilialAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { LocaisService } from './locais.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/locais')
@RequireFilialAccess()
export class LocaisController {
  constructor(private readonly locais: LocaisService) {}
  @Get() listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.locais.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
  @Post() criar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.locais.criar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }
  @Patch(':id') editar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.locais.editar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      body,
    );
  }
  @Get('saldos') saldos(
    @Req() req: AuthorizationRequest,
    @Query() query: unknown,
  ) {
    return this.locais.listarSaldos(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
  @Get('movimentos') movimentos(
    @Req() req: AuthorizationRequest,
    @Query() query: unknown,
  ) {
    return this.locais.listarMovimentos(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
  @Post('movimentos') movimentar(
    @Req() req: AuthorizationRequest,
    @Body() body: unknown,
  ) {
    return this.locais.movimentar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }
}
