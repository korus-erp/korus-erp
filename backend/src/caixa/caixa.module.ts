import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { CaixaController } from './caixa.controller.js';
import { CaixaRepository } from './caixa.repository.js';
import { CaixaService } from './caixa.service.js';
import { PrismaCaixaRepository } from './prisma-caixa.repository.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [CaixaController],
  providers: [
    CaixaService,
    { provide: CaixaRepository, useClass: PrismaCaixaRepository },
  ],
  exports: [CaixaService],
})
export class CaixaModule {}
