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
import { ProcessarConvitesService } from './processar-convites.service.js';
import { EmailModule } from '../email/email.module.js';
import { EntregaConviteFactory } from './entrega-convite.factory.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [DatabaseModule, AuthorizationModule, EmailModule, AuthModule],
  controllers: [AdministradoresController, AtivacaoAdministradorController],
  exports: [ProcessarConvitesService],
  providers: [
    AdministradoresService,
    ProcessarConvitesService,
    EntregaConviteFactory,
    {
      provide: AdministradoresRepository,
      useClass: PrismaAdministradoresRepository,
    },
  ],
})
export class AdministradoresModule {}
