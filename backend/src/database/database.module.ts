import { Module } from '@nestjs/common';
import { DatabaseConfig } from './database-config.js';
import { PrismaService } from './prisma.service.js';
import {
  PrismaGlobalTransactionExecutor,
  PrismaInternalTenantTransactionExecutor,
  PrismaTenantTransactionExecutor,
} from './prisma-transaction-executors.js';
import {
  GlobalTransactionExecutor,
  InternalTenantTransactionExecutor,
  TenantTransactionExecutor,
} from './transaction-executors.js';

@Module({
  providers: [
    { provide: DatabaseConfig, useFactory: () => new DatabaseConfig() },
    PrismaService,
    {
      provide: GlobalTransactionExecutor,
      useClass: PrismaGlobalTransactionExecutor,
    },
    {
      provide: TenantTransactionExecutor,
      useClass: PrismaTenantTransactionExecutor,
    },
    {
      provide: InternalTenantTransactionExecutor,
      useClass: PrismaInternalTenantTransactionExecutor,
    },
  ],
  exports: [
    GlobalTransactionExecutor,
    TenantTransactionExecutor,
    InternalTenantTransactionExecutor,
  ],
})
export class DatabaseModule {}
