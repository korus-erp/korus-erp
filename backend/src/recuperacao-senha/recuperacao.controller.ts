import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { RecuperacaoService } from './recuperacao.service.js';
import { LoginOrigin } from '../auth/login-origin.js';

@Controller('auth')
export class RecuperacaoController {
  constructor(
    private readonly service: RecuperacaoService,
    private readonly origem: LoginOrigin,
  ) {}
  @Post('redefinicao')
  @HttpCode(200)
  redefinir(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'no-store');
    return this.service.redefinir(body, this.origem.resolveForAttempt(request));
  }
  @Post('recuperacao')
  @HttpCode(202)
  solicitar(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'no-store');
    return this.service.solicitar(body, this.origem.resolveForAttempt(request));
  }
}
