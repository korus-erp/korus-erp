import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { RequireGlobalAccess } from '../authorization/authorization.decorators.js';
import type {
  AuthorizationRequest,
  GlobalAuthorizationContext,
} from '../authorization/authorization-context.js';
import { AdministradoresService } from './administradores.service.js';
import { LoginOrigin } from '../auth/login-origin.js';

@Controller('super-admin')
@RequireGlobalAccess()
export class AdministradoresController {
  constructor(private readonly service: AdministradoresService) {}
  @Get('empresas/:empresaId/administradores')
  listar(
    @Req() request: AuthorizationRequest,
    @Param('empresaId') empresaId: string,
    @Query() query: unknown,
  ) {
    return this.service.listar(
      request.authorizationContext as GlobalAuthorizationContext,
      empresaId,
      query,
    );
  }
  @Get('empresas/:empresaId/administradores/:usuarioId')
  consultar(
    @Req() request: AuthorizationRequest,
    @Param('empresaId') empresaId: string,
    @Param('usuarioId') usuarioId: string,
  ) {
    return this.service.consultar(
      request.authorizationContext as GlobalAuthorizationContext,
      empresaId,
      usuarioId,
    );
  }
  @Get('empresas/:empresaId/administradores/:usuarioId/convite')
  @Header('Cache-Control', 'no-store')
  consultarConvite(
    @Req() request: AuthorizationRequest,
    @Param('empresaId') empresaId: string,
    @Param('usuarioId') usuarioId: string,
  ) {
    return this.service.consultarConvite(
      request.authorizationContext as GlobalAuthorizationContext,
      empresaId,
      usuarioId,
    );
  }
  @Post('empresas/:empresaId/administradores')
  criar(
    @Req() request: AuthorizationRequest,
    @Param('empresaId') empresaId: string,
    @Body() input: unknown,
  ) {
    return this.service.criar(
      request.authorizationContext as GlobalAuthorizationContext,
      empresaId,
      input,
    );
  }
  @Post('administradores/:usuarioId/convite')
  @HttpCode(202)
  solicitar(
    @Req() request: AuthorizationRequest,
    @Param('usuarioId') usuarioId: string,
  ) {
    return this.service.solicitar(
      request.authorizationContext as GlobalAuthorizationContext,
      usuarioId,
    );
  }
}

@Controller('auth')
export class AtivacaoAdministradorController {
  constructor(
    private readonly service: AdministradoresService,
    private readonly origem: LoginOrigin,
  ) {}
  @Post('ativacao/validar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  validar(@Req() request: FastifyRequest, @Body() input: unknown) {
    return this.service.validarConvite(input, this.origem.resolveForAttempt(request));
  }
  @Post('ativacao')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  ativar(@Req() request: FastifyRequest, @Body() input: unknown) {
    return this.service.ativar(input, this.origem.resolveForAttempt(request));
  }
}
