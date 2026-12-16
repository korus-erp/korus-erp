import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuthRepository } from './auth.repository.js';
import { PrismaAuthRepository } from './prisma-auth.repository.js';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { SessionGuard } from './session.guard.js';
import { AuthConfig } from './auth.config.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionGuard,
    { provide: AuthRepository, useClass: PrismaAuthRepository },
    { provide: AuthConfig, useFactory: () => new AuthConfig() },
  ],
  exports: [SessionGuard, AuthService, AuthRepository, AuthConfig],
})
export class AuthModule {}
