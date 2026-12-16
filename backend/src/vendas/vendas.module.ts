import { ExpirarVendasService } from './expirar-vendas.service.js';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { VendasController } from './vendas.controller.js';
import { VendasRepository } from './vendas.repository.js';
import { PrismaVendasRepository } from './prisma-vendas.repository.js';
import { VendasService } from './vendas.service.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [VendasController],
  providers: [
    VendasService,
    ExpirarVendasService,
    { provide: VendasRepository, useClass: PrismaVendasRepository },
  ],
})
export class VendasModule {}
