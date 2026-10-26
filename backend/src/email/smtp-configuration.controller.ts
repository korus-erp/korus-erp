import { Body, Controller, Get, Header, HttpCode, Post, Req } from '@nestjs/common';
import { RequireGlobalAccess } from '../authorization/authorization.decorators.js';
import type { AuthorizationRequest, GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { SmtpConfigurationService } from './smtp-configuration.service.js';

@Controller('super-admin/configuracao-smtp')
@RequireGlobalAccess()
export class SmtpConfigurationController {
  constructor(private readonly service: SmtpConfigurationService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  consultar(@Req() request: AuthorizationRequest) {
    return this.service.consultar(request.authorizationContext as GlobalAuthorizationContext);
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  salvar(@Req() request: AuthorizationRequest, @Body() input: unknown) {
    return this.service.salvar(request.authorizationContext as GlobalAuthorizationContext, input);
  }
}
