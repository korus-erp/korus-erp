import { Module } from '@nestjs/common';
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
    EstoqueService,
    { provide: EstoqueRepository, useClass: PrismaEstoqueRepository },
  ],
  exports: [EstoqueService],
})
export class EstoqueModule {}
