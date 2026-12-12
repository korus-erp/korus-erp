import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type {
  AuthorizationRequest,
  FilialAuthorizationContext,
} from '../authorization/authorization-context.js';
import { RequireFilialAccess } from '../authorization/authorization.decorators.js';
import { VendasService } from './vendas.service.js';

type RequestFilial = AuthorizationRequest & {
  authorizationContext: FilialAuthorizationContext;
};

@Controller('empresas/:empresaId/filiais/:filialId/vendas')
@RequireFilialAccess()
export class VendasController {
  constructor(private readonly vendas: VendasService) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  iniciar(@Req() req: RequestFilial, @Body() input: unknown) {
    return this.vendas.iniciar(req.authorizationContext, input);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  listar(@Req() req: RequestFilial, @Query() input: unknown) {
    return this.vendas.listar(req.authorizationContext, input);
  }

  @Get(':vendaId')
  @Header('Cache-Control', 'no-store')
  consultar(@Req() req: RequestFilial, @Param('vendaId') id: string) {
    return this.vendas.consultar(req.authorizationContext, id);
  }

  @Put(':vendaId/cliente')
  @Header('Cache-Control', 'no-store')
  vincular(
    @Req() req: RequestFilial,
    @Param('vendaId') id: string,
    @Body() input: unknown,
  ) {
    return this.vendas.vincular(req.authorizationContext, id, input);
  }

  @Post('clientes/busca')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  buscar(@Req() req: RequestFilial, @Body() input: unknown) {
    return this.vendas.buscar(req.authorizationContext, input);
  }

  @Get(':vendaId/historico')
  @Header('Cache-Control', 'no-store')
  historico(
    @Req() req: RequestFilial,
    @Param('vendaId') id: string,
    @Query() input: unknown,
  ) {
    return this.vendas.historico(req.authorizationContext, id, input);
  }
}
