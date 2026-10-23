import {
  Body,
  Controller,
  Delete,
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
import { ProdutosService } from './produtos.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/produtos')
@RequireFilialAccess()
export class ProdutosController {
  constructor(private readonly produtos: ProdutosService) {}

  @Get()
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.produtos.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @Get(':id')
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.produtos.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
    );
  }

  @Post()
  criar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.produtos.criar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }

  @Patch(':id')
  editar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.produtos.editar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      body,
    );
  }

  @Delete(':id')
  excluir(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.produtos.excluir(
      req.authorizationContext as TenantAuthorizationContext,
      id,
    );
  }
}
