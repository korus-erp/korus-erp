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
  ForbiddenException,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService } from './auth.service.js';
import { AuthConfig } from './auth.config.js';
import { cookieOptions, SESSION_COOKIE } from './auth-http.js';
import { SessionGuard, type AuthenticatedRequest } from './session.guard.js';
import { LoginOrigin } from './login-origin.js';
import { LoginTelemetry } from './login-telemetry.js';
import { LoginUnavailableException } from '../common/errors/login-error.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AuthConfig,
    private readonly loginOrigin: LoginOrigin,
    private readonly telemetry: LoginTelemetry,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'no-store');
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
    let ip: string | null;
    try {
      ip = this.loginOrigin.resolve(request);
    } catch (error) {
      this.telemetry.record('origin_failure');
      if (error instanceof LoginUnavailableException)
        this.telemetry.record('unavailable');
      if (
        error instanceof ForbiddenException ||
        error instanceof LoginUnavailableException
      )
        throw error;
      this.telemetry.record('unavailable');
      throw new LoginUnavailableException();
    }
    const { token, identidade } = await this.auth
      .login(body.email.trim(), body.senha, ip)
      .catch((error) => {
        if (error instanceof LoginUnavailableException)
          this.telemetry.record('unavailable');
        throw error;
      });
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
