import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { OrdensServicoController } from './ordens-servico.controller.js';
import { OrdensServicoRepository } from './ordens-servico.repository.js';
import { OrdensServicoService } from './ordens-servico.service.js';
import { PrismaOrdensServicoRepository } from './prisma-ordens-servico.repository.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [OrdensServicoController],
  providers: [
    OrdensServicoService,
    { provide: OrdensServicoRepository, useClass: PrismaOrdensServicoRepository },
  ],
  exports: [OrdensServicoService],
})
export class OrdensServicoModule {}
