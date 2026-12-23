import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import {
  ClientesController,
  ClientesConsolidadosController,
} from './clientes.controller.js';
import { ClientesRepository } from './clientes.repository.js';
import { ClientesService } from './clientes.service.js';
import { PrismaClientesRepository } from './prisma-clientes.repository.js';

@Module({
  imports: [AuthorizationModule, AuditModule],
  controllers: [ClientesController, ClientesConsolidadosController],
  providers: [
    ClientesService,
    { provide: ClientesRepository, useClass: PrismaClientesRepository },
  ],
})
export class ClientesModule {}
