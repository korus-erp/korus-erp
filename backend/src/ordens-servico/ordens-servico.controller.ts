import { Body, Controller, Header, Param, Post, Req } from '@nestjs/common';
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
}
