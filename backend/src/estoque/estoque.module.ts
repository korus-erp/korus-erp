import { Module } from '@nestjs/common';
import { ReconciliacaoService } from './reconciliacao.service.js';
import { ReconciliacaoRepository } from './reconciliacao.repository.js';
import { PrismaReconciliacaoRepository } from './prisma-reconciliacao.repository.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EstoqueController } from './estoque.controller.js';
import { EstoqueRepository } from './estoque.repository.js';
import { EstoqueService } from './estoque.service.js';
import { PrismaEstoqueRepository } from './prisma-estoque.repository.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [EstoqueController],
  providers: [
    ReconciliacaoService,
    {
      provide: ReconciliacaoRepository,
      useClass: PrismaReconciliacaoRepository,
    },
    EstoqueService,
    { provide: EstoqueRepository, useClass: PrismaEstoqueRepository },
  ],
  exports: [EstoqueService],
})
export class EstoqueModule {}
