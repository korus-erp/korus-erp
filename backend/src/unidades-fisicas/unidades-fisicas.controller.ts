import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { RequireFilialAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { UnidadesFisicasService } from './unidades-fisicas.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/unidades-fisicas')
@RequireFilialAccess()
export class UnidadesFisicasController {
  constructor(private readonly unidades: UnidadesFisicasService) {}

  @Post()
  criar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.unidades.criar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }

  @Get()
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.unidades.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @Get(':id')
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.unidades.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
    );
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('busca')
  buscar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.unidades.buscarPorImei(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }
}
