import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { UnidadesFisicasController } from './unidades-fisicas.controller.js';
import { UnidadesFisicasRepository } from './unidades-fisicas.repository.js';
import { UnidadesFisicasService } from './unidades-fisicas.service.js';
import { PrismaUnidadesFisicasRepository } from './prisma-unidades-fisicas.repository.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [UnidadesFisicasController],
  providers: [
    UnidadesFisicasService,
    {
      provide: UnidadesFisicasRepository,
      useClass: PrismaUnidadesFisicasRepository,
    },
  ],
  exports: [UnidadesFisicasService],
})
export class UnidadesFisicasModule {}
