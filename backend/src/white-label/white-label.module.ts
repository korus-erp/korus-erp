import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { PrismaWhiteLabelCapability, PrismaWhiteLabelRepository, WhiteLabelCapability } from './prisma-white-label.repository.js';
import { WhiteLabelController } from './white-label.controller.js';
import { WhiteLabelRepository } from './white-label.repository.js';
import { WhiteLabelService } from './white-label.service.js';
import { R2WhiteLabelStorage, WhiteLabelStorage } from './white-label.storage.js';
import { PublicacaoController } from './publicacao.controller.js';
import { PublicacaoRepository } from './publicacao.repository.js';
import { PublicacaoService } from './publicacao.service.js';
import { WhiteLabelLimpeza } from './white-label-limpeza.js';

@Module({
  imports: [AuditModule, AuthorizationModule, DatabaseModule],
  controllers: [WhiteLabelController, PublicacaoController],
  providers: [
    WhiteLabelService,
    PublicacaoRepository,
    PublicacaoService,
    WhiteLabelLimpeza,
    { provide: WhiteLabelCapability, useClass: PrismaWhiteLabelCapability },
    { provide: WhiteLabelRepository, useClass: PrismaWhiteLabelRepository },
    { provide: WhiteLabelStorage, useClass: R2WhiteLabelStorage },
  ],
  exports: [PublicacaoService],
})
export class WhiteLabelModule {}
