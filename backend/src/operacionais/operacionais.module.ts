import { Module } from '@nestjs/common';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { AdministradoresModule } from '../administradores/administradores.module.js';
import { OperacionaisController } from './operacionais.controller.js';
import { OperacionaisService } from './operacionais.service.js';
import { OperacionaisRepository } from './operacionais.repository.js';
import { PrismaOperacionaisRepository } from './prisma-operacionais.repository.js';

@Module({
  imports: [AuthorizationModule, AdministradoresModule],
  controllers: [OperacionaisController],
  providers: [
    OperacionaisService,
    { provide: OperacionaisRepository, useClass: PrismaOperacionaisRepository },
  ],
})
export class OperacionaisModule {}
