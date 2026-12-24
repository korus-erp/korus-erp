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
  StreamableFile,
} from '@nestjs/common';
import type {
  AuthorizationRequest,
  ConsolidatedAuthorizationContext,
  FilialAuthorizationContext,
} from '../authorization/authorization-context.js';
import {
  RequireFilialAccess,
  RequireConsolidatedRead,
} from '../authorization/authorization.decorators.js';
import { OrcamentosService } from './orcamentos.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/orcamentos')
@RequireFilialAccess()
export class OrcamentosController {
  constructor(private readonly service: OrcamentosService) {}
  @Post(':id/converter')
  @Header('Cache-Control', 'private, no-store')
  converter(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.service.converter(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      input,
    );
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.service.listar(
      req.authorizationContext as FilialAuthorizationContext,
      query,
    );
  }
  @Post('pesquisar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  pesquisar(@Req() req: AuthorizationRequest, @Body() input: unknown) {
    return this.service.listar(
      req.authorizationContext as FilialAuthorizationContext,
      input,
      true,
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
  @Get(':id/versoes/:comercial/pdf')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async pdf(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Param('comercial') comercial: string,
  ) {
    const { bytes, nome } = await this.service.pdf(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      comercial,
    );
    return new StreamableFile(bytes, {
      type: 'application/pdf',
      disposition: 'inline; filename="' + nome + '"',
    });
  }
  @Get(':id/versoes/:comercial')
  @Header('Cache-Control', 'no-store')
  versao(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Param('comercial') comercial: string,
  ) {
    return this.service.versao(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      comercial,
    );
  }
  @Get(':id/revisao')
  @Header('Cache-Control', 'no-store')
  revisao(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.service.consultar(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      true,
    );
  }
  @Post(':id/revisar')
  @Header('Cache-Control', 'no-store')
  revisar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.service.revisar(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      input,
      'INICIAR',
    );
  }
  @Post(':id/cancelar')
  @Header('Cache-Control', 'no-store')
  cancelar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.service.cancelar(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      input,
    );
  }
  @Post(':id/descartar')
  @Header('Cache-Control', 'no-store')
  descartar(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.service.revisar(
      req.authorizationContext as FilialAuthorizationContext,
      id,
      input,
      'DESCARTAR',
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
  @Post(':id/conferir')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  conferir(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.service.conferir(
      req.authorizationContext as FilialAuthorizationContext,
      id,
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

@Controller('empresas/:empresaId/orcamentos')
export class ConsultaOrcamentosController {
  constructor(private readonly service: OrcamentosService) {}
  @RequireConsolidatedRead()
  @Get()
  @Header('Cache-Control', 'no-store')
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.service.listar(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      query,
    );
  }
  @RequireConsolidatedRead('empresaId', { consultaPost: true })
  @Post('pesquisar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  pesquisar(@Req() req: AuthorizationRequest, @Body() input: unknown) {
    return this.service.listar(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      input,
      true,
    );
  }
  @RequireConsolidatedRead()
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  consultar(@Req() req: AuthorizationRequest, @Param('id') id: string) {
    return this.service.consultar(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      id,
    );
  }
  @RequireConsolidatedRead()
  @Get(':id/versoes/:comercial/pdf')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async pdf(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Param('comercial') comercial: string,
  ) {
    const { bytes, nome } = await this.service.pdf(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      id,
      comercial,
    );
    return new StreamableFile(bytes, {
      type: 'application/pdf',
      disposition: 'inline; filename="' + nome + '"',
    });
  }
  @RequireConsolidatedRead()
  @Get(':id/versoes/:comercial')
  @Header('Cache-Control', 'no-store')
  versao(
    @Req() req: AuthorizationRequest,
    @Param('id') id: string,
    @Param('comercial') comercial: string,
  ) {
    return this.service.versao(
      req.authorizationContext as ConsolidatedAuthorizationContext,
      id,
      comercial,
    );
  }
}
