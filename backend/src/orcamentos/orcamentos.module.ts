import { EstoqueModule } from '../estoque/estoque.module.js';
import { WhiteLabelModule } from '../white-label/white-label.module.js';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import {
  OrcamentosController,
  ConsultaOrcamentosController,
} from './orcamentos.controller.js';
import { OrcamentosRepository } from './orcamentos.repository.js';
import { OrcamentosService } from './orcamentos.service.js';
import { PrismaOrcamentosRepository } from './prisma-orcamentos.repository.js';
@Module({
  exports: [OrcamentosService],
  imports: [EstoqueModule, AuthorizationModule, AuditModule, WhiteLabelModule],
  controllers: [OrcamentosController, ConsultaOrcamentosController],
  providers: [
    OrcamentosService,
    { provide: OrcamentosRepository, useClass: PrismaOrcamentosRepository },
  ],
})
export class OrcamentosModule {}
