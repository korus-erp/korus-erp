import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService } from './auth.service.js';
import { AuthConfig } from './auth.config.js';
import { cookieOptions, SESSION_COOKIE } from './auth-http.js';
import { SessionGuard, type AuthenticatedRequest } from './session.guard.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AuthConfig,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if (
      !body ||
      typeof body !== 'object' ||
      !('email' in body) ||
      !('senha' in body) ||
      typeof body.email !== 'string' ||
      typeof body.senha !== 'string' ||
      !body.email.trim() ||
      !body.senha ||
      Object.keys(body).some((key) => !['email', 'senha'].includes(key))
    ) {
      throw new BadRequestException('Informe e-mail e senha.');
    }
    // Preserve existing exact/global email uniqueness; do not invent case folding.
    const { token, identidade } = await this.auth.login(
      body.email.trim(),
      body.senha,
    );
    reply.header('Cache-Control', 'no-store');
    reply.setCookie(SESSION_COOKIE, token, cookieOptions(this.config, request));
    return identidade;
  }

  @Get('session')
  @UseGuards(SessionGuard)
  session(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'no-store');
    return this.auth.consultarSessao(request.identidade);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    // Validation and revocation are a single database transaction. Repeated
    // calls return 401, clear the cookie again, and cannot resurrect the session.
    reply.clearCookie(SESSION_COOKIE, cookieOptions(this.config, request));
    reply.header('Cache-Control', 'no-store');
    await this.auth.validar(request.cookies[SESSION_COOKIE], true);
  }
}
