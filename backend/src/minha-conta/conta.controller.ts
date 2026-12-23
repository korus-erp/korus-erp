import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  SessionGuard,
  type AuthenticatedRequest,
} from '../auth/session.guard.js';
import { AuthConfig } from '../auth/auth.config.js';
import { LoginOrigin } from '../auth/login-origin.js';
import { cookieOptions, SESSION_COOKIE } from '../auth/auth-http.js';
import { hashToken } from '../auth/auth.service.js';
import type { FastifyReply } from 'fastify';
import { ContaService } from './conta.service.js';

@Controller('auth/minha-conta')
@UseGuards(SessionGuard)
export class ContaController {
  constructor(
    private readonly conta: ContaService,
    private readonly config: AuthConfig,
    private readonly origem: LoginOrigin,
  ) {}
  private titular(r: AuthenticatedRequest) {
    if (Object.keys(r.query ?? {}).length) throw new BadRequestException();
    return {
      sessao: hashToken(r.cookies[SESSION_COOKIE]!),
      id: r.identidade.usuarioId,
    };
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  ler(@Req() r: AuthenticatedRequest) {
    return this.conta.ler(this.titular(r).sessao);
  }
  @Patch('nome')
  @Header('Cache-Control', 'no-store')
  nome(@Req() r: AuthenticatedRequest, @Body() body: unknown) {
    return this.conta.nome(this.titular(r).sessao, body);
  }
  @Post('trocas-email')
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  solicitar(@Req() r: AuthenticatedRequest, @Body() body: unknown) {
    return this.conta.solicitar({ ...this.titular(r), ip: this.origem.resolveForAttempt(r) }, body);
  }
  @Post('trocas-email/confirmar')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async confirmar(
    @Req() r: AuthenticatedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.conta.confirmar(this.titular(r).sessao, body);
    reply.clearCookie(SESSION_COOKIE, cookieOptions(this.config, r));
  }
  @Post('senha')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async senha(
    @Req() r: AuthenticatedRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.conta.senha({ ...this.titular(r), ip: this.origem.resolveForAttempt(r) }, body);
    reply.clearCookie(SESSION_COOKIE, cookieOptions(this.config, r));
  }
}
