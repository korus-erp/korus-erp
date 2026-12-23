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
import type {
  AuthorizationRequest,
  FilialAuthorizationContext,
  ConsolidatedAuthorizationContext,
} from '../authorization/authorization-context.js';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
} from '../authorization/authorization.decorators.js';
import { ClientesService } from './clientes.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/clientes')
@RequireFilialAccess()
export class ClientesController {
  constructor(private readonly clientes: ClientesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.clientes.listar(
      req.authorizationContext as FilialAuthorizationContext,
      query,
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.clientes.consultar(
      req.authorizationContext as FilialAuthorizationContext,
      id,
    );
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  criar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.clientes.criar(
      req.authorizationContext as FilialAuthorizationContext,
      body,
    );
  }

  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  editar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.clientes.editar(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      body,
    );
  }

  @Post('busca')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  buscar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.clientes.buscar(
      req.authorizationContext as FilialAuthorizationContext,
      body,
    );
  }

  @Post('selecao')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  selecionar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.clientes.selecionar(
      req.authorizationContext as FilialAuthorizationContext,
      body,
    );
  }
}

@Controller('empresas/:empresaId/clientes')
export class ClientesConsolidadosController {
  constructor(private readonly clientes: ClientesService) {}

  @Get()
  @RequireConsolidatedRead()
  @Header('Cache-Control', 'no-store')
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.clientes.listar(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      query,
    );
  }

  @Get(':id')
  @RequireConsolidatedRead()
  @Header('Cache-Control', 'no-store')
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.clientes.consultar(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      id,
    );
  }

  @Post('busca')
  @RequireConsolidatedRead('empresaId', { consultaPost: true })
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  buscar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.clientes.buscar(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      body,
    );
  }
}
