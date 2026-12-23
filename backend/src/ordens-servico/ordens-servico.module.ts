import { ObjectStorage, R2Storage } from '../infraestrutura/object-storage.js';
import { AnexosController } from './anexos/anexos.controller.js';
import { AnexosRepository } from './anexos/anexos.repository.js';
import { AnexosService, ReconciliadorAnexos } from './anexos/anexos.service.js';
import { LimiteProcessamento } from './anexos/arquivo.js';
import { WhiteLabelModule } from '../white-label/white-label.module.js';
import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { EstoqueModule } from '../estoque/estoque.module.js';
import {
  OrdensServicoController,
  OrdensServicoConsolidadoController,
  OrdensServicoLinkController,
} from './ordens-servico.controller.js';
import { OrdensServicoRepository } from './ordens-servico.repository.js';
import { OrdensServicoService } from './ordens-servico.service.js';
import { PrismaOrdensServicoRepository } from './prisma-ordens-servico.repository.js';

@Module({
  imports: [AuthorizationModule, AuditModule, DatabaseModule, EstoqueModule, WhiteLabelModule],
  controllers: [
    AnexosController,
    OrdensServicoController,
    OrdensServicoConsolidadoController,
    OrdensServicoLinkController,
  ],
  providers: [
    AnexosRepository,
    AnexosService,
    ReconciliadorAnexos,
    LimiteProcessamento,
    { provide: ObjectStorage, useFactory: () => new R2Storage() },
    OrdensServicoService,
    {
      provide: OrdensServicoRepository,
      useClass: PrismaOrdensServicoRepository,
    },
  ],
  exports: [OrdensServicoService],
})
export class OrdensServicoModule {}
