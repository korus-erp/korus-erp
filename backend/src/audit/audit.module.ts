import { Module } from '@nestjs/common';
import { PrismaAuditRepositoryFactory } from './infrastructure/prisma-audit.repository.js';

@Module({
  providers: [PrismaAuditRepositoryFactory],
  exports: [PrismaAuditRepositoryFactory],
})
export class AuditModule {}
