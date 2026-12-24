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
} from '../authorization/authorization-context.js';
import { RequireFilialAccess } from '../authorization/authorization.decorators.js';
import { OrcamentosService } from './orcamentos.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/orcamentos')
@RequireFilialAccess()
export class OrcamentosController {
  constructor(private readonly service: OrcamentosService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.service.listar(
      req.authorizationContext as FilialAuthorizationContext,
      query,
    );
  }
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.service.consultar(
      req.authorizationContext as FilialAuthorizationContext,
      id,
    );
  }
  @Post('produtos')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  produtos(@Req() req: AuthorizationRequest, @Body() input: unknown) {
    return this.service.produtos(
      req.authorizationContext as FilialAuthorizationContext,
      input,
    );
  }
  @Post()
  @Header('Cache-Control', 'no-store')
  criar(@Req() req: AuthorizationRequest, @Body() input: unknown) {
    return this.service.salvar(
      req.authorizationContext as FilialAuthorizationContext,
      input,
    );
  }
  @Post(':id/emitir')
  @Header('Cache-Control', 'no-store')
  emitir(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.service.emitir(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      input,
    );
  }
  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  editar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.service.salvar(
      req.authorizationContext as FilialAuthorizationContext,
      input,
      id,
    );
  }
}
