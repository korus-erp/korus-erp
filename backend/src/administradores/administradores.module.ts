import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import {
  AdministradoresController,
  AtivacaoAdministradorController,
} from './administradores.controller.js';
import { AdministradoresService } from './administradores.service.js';
import { AdministradoresRepository } from './administradores.repository.js';
import { PrismaAdministradoresRepository } from './prisma-administradores.repository.js';

@Module({
  imports: [DatabaseModule, AuthorizationModule],
  controllers: [AdministradoresController, AtivacaoAdministradorController],
  providers: [
    AdministradoresService,
    {
      provide: AdministradoresRepository,
      useClass: PrismaAdministradoresRepository,
    },
  ],
})
export class AdministradoresModule {}
