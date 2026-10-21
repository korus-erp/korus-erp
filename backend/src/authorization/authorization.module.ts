import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { AuthorizationRepository } from './authorization.repository.js';
import { AuthorizedTenantTransactionExecutor } from './authorized-transaction-executor.js';
import { ConsolidatedReadGuard } from './consolidated-read.guard.js';
import { EmpresaGuard } from './empresa.guard.js';
import { FilialGuard } from './filial.guard.js';
import { GlobalContextGuard } from './global-context.guard.js';
import { PrismaAuthorizationRepository } from './prisma-authorization.repository.js';
import { ProfileGuard } from './profile.guard.js';
import { FilialContextController } from './filial-context.controller.js';
import { FilialContextService } from './filial-context.service.js';
import { FilialContextRepository } from './filial-context.repository.js';
import { PrismaFilialContextRepository } from './prisma-filial-context.repository.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [FilialContextController],
  providers: [
    FilialContextService,
    {
      provide: FilialContextRepository,
      useClass: PrismaFilialContextRepository,
    },
    ProfileGuard,
    GlobalContextGuard,
    EmpresaGuard,
    FilialGuard,
    ConsolidatedReadGuard,
    AuthorizedTenantTransactionExecutor,
    {
      provide: AuthorizationRepository,
      useClass: PrismaAuthorizationRepository,
    },
  ],
  exports: [
    AuthorizationRepository,
    AuthModule,
    ProfileGuard,
    GlobalContextGuard,
    EmpresaGuard,
    FilialGuard,
    ConsolidatedReadGuard,
    AuthorizedTenantTransactionExecutor,
  ],
})
export class AuthorizationModule {}
