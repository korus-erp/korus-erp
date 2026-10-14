import { Body, Controller, Param, Post, Req } from '@nestjs/common';
import { RequireGlobalAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  GlobalAuthorizationContext,
} from '../authorization/authorization-context.js';
import { AdministrarContasService } from './application/administrar-contas.service.js';

@Controller('super-admin/usuarios')
@RequireGlobalAccess()
export class ContasAdministrativasController {
  constructor(private readonly contas: AdministrarContasService) {}

  @Post(':id/bloquear')
  bloquear(@Req() request: AuthorizationRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.contas.bloquear(
      request.authorizationContext as GlobalAuthorizationContext,
      id,
      body,
    );
  }

  @Post(':id/desbloquear')
  desbloquear(@Req() request: AuthorizationRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.contas.desbloquear(
      request.authorizationContext as GlobalAuthorizationContext,
      id,
      body,
    );
  }
}
