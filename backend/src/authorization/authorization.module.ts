import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { AuthorizationExampleController } from './authorization-example.controller.js';
import { AuthorizationExampleService } from './authorization-example.service.js';
import { AuthorizationRepository } from './authorization.repository.js';
import { AuthorizedTenantTransactionExecutor } from './authorized-transaction-executor.js';
import { ConsolidatedReadGuard } from './consolidated-read.guard.js';
import { EmpresaGuard } from './empresa.guard.js';
import { FilialGuard } from './filial.guard.js';
import { GlobalContextGuard } from './global-context.guard.js';
import { PrismaAuthorizationRepository } from './prisma-authorization.repository.js';
import { ProfileGuard } from './profile.guard.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [AuthorizationExampleController],
  providers: [
    ProfileGuard,
    GlobalContextGuard,
    EmpresaGuard,
    FilialGuard,
    ConsolidatedReadGuard,
    AuthorizedTenantTransactionExecutor,
    AuthorizationExampleService,
    {
      provide: AuthorizationRepository,
      useClass: PrismaAuthorizationRepository,
    },
  ],
  exports: [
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
