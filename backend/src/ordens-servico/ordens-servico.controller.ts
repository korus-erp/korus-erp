import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  SetMetadata,
  StreamableFile,
} from '@nestjs/common';
import {
  RequireConsolidatedRead,
  RequireFilialAccess,
} from '../authorization/authorization.decorators.js';
import { CONSOLIDATED_READ_POST } from '../authorization/authorization.metadata.js';
import type {
  AuthorizationRequest,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { OrdensServicoService } from './ordens-servico.service.js';

@Controller('empresas/:empresaId/filiais/:filialId/ordens-servico')
@RequireFilialAccess()
export class OrdensServicoController {
  constructor(private readonly ordens: OrdensServicoService) {}

  @Header('Cache-Control', 'no-store')
  @Get()
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.ordens.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('busca')
  buscar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.ordens.listar(req.authorizationContext as TenantAuthorizationContext, body, true);
  }

  @Header('Cache-Control', 'no-store')
  @Get(':osId')
  consultar(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Query() query: unknown,
  ) {
    return this.ordens.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      query,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post()
  receber(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.ordens.receber(
      req.authorizationContext as TenantAuthorizationContext,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/diagnostico/iniciar')
  iniciarDiagnostico(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
  ) {
    return this.ordens.iniciarDiagnostico(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/garantia/decisao')
  decidirGarantia(@Req() req: AuthorizationRequest, @Param('osId') osId: string, @Body() body: unknown) {
    return this.ordens.decidirGarantia(req.authorizationContext as TenantAuthorizationContext, osId, body);
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/execucao/iniciar')
  iniciarExecucao(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
  ) {
    return this.ordens.iniciarExecucao(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/execucao/concluir')
  concluirServico(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.concluirServico(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/retirada')
  registrarRetirada(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.registrarRetirada(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/tecnico')
  atribuirTecnico(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.atribuirTecnico(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/custodia/saida-terceiro')
  registrarSaidaTerceiro(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.registrarSaidaTerceiro(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/custodia/retorno-filial')
  registrarRetornoFilial(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.registrarRetornoFilial(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/pagamentos')
  registrarPagamento(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.registrarPagamento(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Get(':osId/pagamentos')
  consultarPagamentos(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
  ) {
    return this.ordens.consultarPagamentos(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/financeiro/eventos')
  registrarEventoFinanceiro(@Req() req: AuthorizationRequest, @Param('osId') osId: string, @Body() body: unknown) {
    return this.ordens.registrarEventoFinanceiro(req.authorizationContext as TenantAuthorizationContext, osId, body);
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/pecas')
  consumirPeca(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.consumirPeca(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Get(':osId/pecas')
  listarPecas(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Query() query: unknown,
  ) {
    return this.ordens.listarPecas(
      req.authorizationContext as TenantAuthorizationContext, osId, query,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/pecas/:usoId/estornos')
  estornarPeca(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Param('usoId') usoId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.estornarPeca(
      req.authorizationContext as TenantAuthorizationContext, osId, usoId, body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/pecas/estornos/:estornoId/conferencias')
  conferirPeca(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Param('estornoId') estornoId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.conferirPeca(
      req.authorizationContext as TenantAuthorizationContext, osId, estornoId, body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/propostas')
  publicarProposta(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Body() body: unknown,
  ) {
    return this.ordens.publicarProposta(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      body,
    );
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/decisoes/presencial')
  decidirPresencial(@Req() req: AuthorizationRequest, @Param('osId') osId: string,
    @Body() body: unknown) {
    return this.ordens.decidirPresencial(
      req.authorizationContext as TenantAuthorizationContext, osId, body);
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/propostas/:propostaId/links')
  emitirLink(@Req() req: AuthorizationRequest, @Param('osId') osId: string,
    @Param('propostaId') propostaId: string, @Body() body: unknown) {
    return this.ordens.emitirLink(
      req.authorizationContext as TenantAuthorizationContext, osId, propostaId, body);
  }

  @Header('Cache-Control', 'no-store')
  @Post(':osId/links/:linkId/revogacao')
  revogarLink(@Req() req: AuthorizationRequest, @Param('osId') osId: string,
    @Param('linkId') linkId: string, @Body() body: unknown) {
    return this.ordens.revogarLink(
      req.authorizationContext as TenantAuthorizationContext, osId, linkId, body);
  }
}

@Controller('publico/ordens-servico/proposta')
export class OrdensServicoLinkController {
  constructor(private readonly ordens: OrdensServicoService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  consultar(@Headers('x-os-token') token: unknown) {
    return this.ordens.consultarLink(token);
  }

  @Get('logo')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  async abrirLogo(@Headers('x-os-token') token: unknown, @Query('versao') versao: unknown) {
    const { midia, stream } = await this.ordens.abrirLogoDoLink(token, versao);
    return new StreamableFile(stream, { type: midia.mime, length: midia.tamanho });
  }

  @Post('decisao')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  decidir(@Headers('x-os-token') token: unknown, @Body() body: unknown) {
    return this.ordens.decidirLink(token, body);
  }
}

@Controller('empresas/:empresaId/ordens-servico')
@RequireConsolidatedRead()
export class OrdensServicoConsolidadoController {
  constructor(private readonly ordens: OrdensServicoService) {}

  @Header('Cache-Control', 'no-store')
  @Get()
  listar(@Req() req: AuthorizationRequest, @Query() query: unknown) {
    return this.ordens.listar(
      req.authorizationContext as TenantAuthorizationContext,
      query,
    );
  }

  @SetMetadata(CONSOLIDATED_READ_POST, true)
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Post('busca')
  buscar(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.ordens.listar(req.authorizationContext as TenantAuthorizationContext, body, true);
  }

  @Header('Cache-Control', 'no-store')
  @Get(':osId')
  consultar(
    @Req() req: AuthorizationRequest,
    @Param('osId') osId: string,
    @Query() query: unknown,
  ) {
    return this.ordens.consultar(
      req.authorizationContext as TenantAuthorizationContext,
      osId,
      query,
    );
  }
}
