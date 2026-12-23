import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import type { FastifyReply } from 'fastify';
import { ImportacaoProdutosService } from './importacao-produtos.service.js';
import { RequireFilialAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ProdutosService } from './produtos.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/produtos')
@RequireFilialAccess()
export class ProdutosController {
  constructor(
    private readonly produtos: ProdutosService,
    private readonly importacao: ImportacaoProdutosService,
  ) {}

  @Get('exportar')
  async exportar(
    @Req() req: AuthorizationRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const csv = await this.importacao.exportar(
      req.authorizationContext as TenantAuthorizationContext,
    );
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header(
        'Content-Disposition',
        'attachment; filename="catalogo-produtos.csv"',
      )
      .header('Cache-Control', 'no-store');
    return csv;
  }

  @Post('importacao/previa')
  @RouteConfig({ bodyLimit: 6_100_000 })
  previa(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.importacao.processar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }

  @Post('importacao/confirmar')
  @RouteConfig({ bodyLimit: 6_100_000 })
  confirmar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.importacao.processar(
      req.authorizationContext as TenantAuthorizationContext,
      body,
      true,
    );
  }

  @Get()
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.produtos.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('busca')
  buscar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.produtos.buscarParaVenda(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }

  @Get(':id')
  consultar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Query('paraVenda') paraVenda: unknown,
  ) {
    return this.produtos.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      id,
      paraVenda,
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
