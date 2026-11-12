import { Body, Controller, Get, Header, Headers, Param, Post, Req } from '@nestjs/common';
import { RequireFilialAccess } from '../authorization/authorization.decorators.js';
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
  @Post()
  receber(@Req() req: AuthorizationRequest, @Body() body: unknown) {
    return this.ordens.receber(
      req.authorizationContext as TenantAuthorizationContext,
      body,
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

  @Post('decisao')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  decidir(@Headers('x-os-token') token: unknown, @Body() body: unknown) {
    return this.ordens.decidirLink(token, body);
  }
}
