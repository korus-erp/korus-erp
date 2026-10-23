import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { CriarEmpresaService } from './application/criar-empresa.service.js';
import { AdministrarContasService } from './application/administrar-contas.service.js';
import { EmpresasRepository } from './domain/empresas.repository.js';
import { PrismaEmpresasRepository } from './infrastructure/prisma-empresas.repository.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AdministrarEmpresasService } from './application/administrar-empresas.service.js';
import { EmpresasAdministrativasRepository } from './domain/empresas-administrativas.repository.js';
import { PrismaEmpresasAdministrativasRepository } from './infrastructure/prisma-empresas-administrativas.repository.js';
import { EmpresasAdministrativasController } from './empresas-administrativas.controller.js';
import { ContasAdministrativasController } from './contas-administrativas.controller.js';

@Module({
  imports: [DatabaseModule, AuditModule, AuthorizationModule],
  controllers: [EmpresasAdministrativasController, ContasAdministrativasController],
  providers: [
    CriarEmpresaService,
    AdministrarEmpresasService,
    AdministrarContasService,
    {
      provide: EmpresasAdministrativasRepository,
      useClass: PrismaEmpresasAdministrativasRepository,
    },
    { provide: EmpresasRepository, useClass: PrismaEmpresasRepository },
  ],
  exports: [CriarEmpresaService],
})
export class EmpresasModule {}
