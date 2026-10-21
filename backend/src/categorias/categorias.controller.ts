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
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
} from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { CategoriasService } from './categorias.service.js';

@Controller('empresas/:empresaId')
export class CategoriasController {
  constructor(private readonly categorias: CategoriasService) {}

  @Get('categorias')
  @RequireConsolidatedRead()
  consolidado(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.categorias.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
  @Get('filiais/:filialId/categorias')
  @RequireFilialAccess()
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.categorias.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }
  @Get('filiais/:filialId/categorias/:id')
  @RequireFilialAccess()
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.categorias.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
    );
  }
  @Post('filiais/:filialId/categorias')
  @RequireFilialAccess()
  criar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.categorias.criar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }
  @Patch('filiais/:filialId/categorias/:id')
  @RequireFilialAccess()
  editar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.categorias.editar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      body,
    );
  }
}
