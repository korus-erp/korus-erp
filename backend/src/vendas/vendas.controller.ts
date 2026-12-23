import {
  Body,
  Delete,
  Patch,
  Headers,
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
import {
  RequireFilialAccess,
  RequireProfiles,
} from '../authorization/authorization.decorators.js';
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

  @Get('politica')
  @RequireProfiles('ADMINISTRADOR')
  @Header('Cache-Control', 'no-store')
  politica(@Req() req: RequestFilial) {
    return this.vendas.politica(req.authorizationContext);
  }

  @Put('politica')
  @RequireProfiles('ADMINISTRADOR')
  @Header('Cache-Control', 'no-store')
  configurar(@Req() req: RequestFilial, @Body() input: unknown) {
    return this.vendas.configurar(req.authorizationContext, input);
  }

  @Post(':vendaId/itens')
  @Header('Cache-Control', 'no-store')
  incluir(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Body() input: unknown,
  ) {
    return this.vendas.editar(req.authorizationContext, venda, input);
  }

  @Patch(':vendaId/itens/:itemId')
  @Header('Cache-Control', 'no-store')
  editar(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Param('itemId') item: string,
    @Body() input: unknown,
  ) {
    return this.vendas.editar(req.authorizationContext, venda, input, item);
  }

  @Delete(':vendaId/itens/:itemId')
  @Header('Cache-Control', 'no-store')
  remover(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Param('itemId') item: string,
    @Headers('idempotency-key') chave: string,
    @Headers('x-versao-esperada') versao: string,
  ) {
    return this.vendas.remover(
      req.authorizationContext,
      venda,
      item,
      chave,
      versao,
    );
  }

  @Post(':vendaId/conclusao')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  concluir(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Body() input: unknown,
  ) {
    return this.vendas.concluir(req.authorizationContext, venda, input);
  }

  @Post(':vendaId/devolucoes')
  @Header('Cache-Control', 'no-store')
  devolver(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Body() input: unknown,
  ) {
    return this.vendas.devolver(req.authorizationContext, venda, input);
  }

  @Get(':vendaId/devolucoes')
  @Header('Cache-Control', 'no-store')
  devolucoes(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Query() input: unknown,
  ) {
    return this.vendas.devolucoes(req.authorizationContext, venda, input);
  }

  @Post(':vendaId/devolucoes/:id/inspecoes')
  @Header('Cache-Control', 'no-store')
  inspecionar(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Param('id') id: string,
    @Body() input: unknown,
  ) {
    return this.vendas.inspecionar(req.authorizationContext, venda, input, id);
  }

  @Post(':vendaId/cancelamento/inspecoes')
  @Header('Cache-Control', 'no-store')
  inspecionarCancelamento(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Body() input: unknown,
  ) {
    return this.vendas.inspecionar(req.authorizationContext, venda, input);
  }

  @Post(':vendaId/cancelamento')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  cancelar(
    @Req() req: RequestFilial,
    @Param('vendaId') venda: string,
    @Body() input: unknown,
  ) {
    return this.vendas.cancelar(req.authorizationContext, venda, input);
  }

  @Get('aprovacoes')
  @RequireProfiles('ADMINISTRADOR')
  @Header('Cache-Control', 'no-store')
  fila(@Req() req: RequestFilial, @Query() query: unknown) {
    return this.vendas.fila(req.authorizationContext, query);
  }

  @Put(':vendaId/ajuste-comercial')
  @Header('Cache-Control', 'no-store')
  ajustar(
    @Req() req: RequestFilial,
    @Param('vendaId') id: string,
    @Body() body: unknown,
  ) {
    return this.vendas.ajustar(req.authorizationContext, id, body);
  }

  @Post(':vendaId/aprovacoes')
  @Header('Cache-Control', 'no-store')
  solicitar(
    @Req() req: RequestFilial,
    @Param('vendaId') id: string,
    @Body() body: unknown,
  ) {
    return this.vendas.solicitar(req.authorizationContext, id, body);
  }

  @Post(':vendaId/aprovacoes/:id/decisao')
  @RequireProfiles('ADMINISTRADOR')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  decidir(
    @Req() req: RequestFilial,
    @Param('vendaId') vendaId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.vendas.decidir(req.authorizationContext, vendaId, id, body);
  }

  @Get(':vendaId')
  @Header('Cache-Control', 'no-store')
  consultar(@Req() req: RequestFilial, @Param('vendaId') id: string) {
    return this.vendas.consultar(req.authorizationContext, id);
  }

  @Get(':vendaId/comprovante')
  @Header('Cache-Control', 'no-store')
  comprovante(@Req() req: RequestFilial, @Param('vendaId') id: string) {
    return this.vendas.comprovante(req.authorizationContext, id);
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
