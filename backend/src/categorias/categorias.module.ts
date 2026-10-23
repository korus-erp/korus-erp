import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { CategoriasController } from './categorias.controller.js';
import { CategoriasService } from './categorias.service.js';
import { CategoriasRepository } from './categorias.repository.js';
import { PrismaCategoriasRepository } from './prisma-categorias.repository.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [CategoriasController],
  providers: [
    CategoriasService,
    { provide: CategoriasRepository, useClass: PrismaCategoriasRepository },
  ],
})
export class CategoriasModule {}
