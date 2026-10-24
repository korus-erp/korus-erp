import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { LocaisController } from './locais.controller.js';
import { LocaisRepository } from './locais.repository.js';
import { LocaisService } from './locais.service.js';
import { PrismaLocaisRepository } from './prisma-locais.repository.js';
@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [LocaisController],
  providers: [
    LocaisService,
    { provide: LocaisRepository, useClass: PrismaLocaisRepository },
  ],
  exports: [LocaisService],
})
export class LocaisModule {}
