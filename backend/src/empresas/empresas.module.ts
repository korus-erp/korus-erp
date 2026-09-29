import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { CriarEmpresaService } from './application/criar-empresa.service.js';
import { EmpresasRepository } from './domain/empresas.repository.js';
import { PrismaEmpresasRepository } from './infrastructure/prisma-empresas.repository.js';

@Module({
  imports: [DatabaseModule, AuditModule],
  providers: [
    CriarEmpresaService,
    { provide: EmpresasRepository, useClass: PrismaEmpresasRepository },
  ],
  exports: [CriarEmpresaService],
})
export class EmpresasModule {}
