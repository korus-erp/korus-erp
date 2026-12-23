import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuthRepository } from './auth.repository.js';
import { PrismaAuthRepository } from './prisma-auth.repository.js';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { SessionGuard } from './session.guard.js';
import { AuthConfig } from './auth.config.js';
import { LoginRateLimitConfig } from './login-rate-limit.config.js';
import { LoginRateLimitRepository } from './login-rate-limit.repository.js';
import { PrismaLoginRateLimitRepository } from './prisma-login-rate-limit.repository.js';
import { LoginRateLimitService } from './login-rate-limit.service.js';
import { LoginOrigin } from './login-origin.js';
import { LoginTelemetry } from './login-telemetry.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    LoginRateLimitService,
    LoginOrigin,
    LoginTelemetry,
    {
      provide: LoginRateLimitRepository,
      useClass: PrismaLoginRateLimitRepository,
    },
    {
      provide: LoginRateLimitConfig,
      useFactory: () => new LoginRateLimitConfig(),
    },
    SessionGuard,
    { provide: AuthRepository, useClass: PrismaAuthRepository },
    { provide: AuthConfig, useFactory: () => new AuthConfig() },
  ],
  exports: [SessionGuard, AuthService, AuthRepository, AuthConfig, LoginOrigin],
})
export class AuthModule {}
