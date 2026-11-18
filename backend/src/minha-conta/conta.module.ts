import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { EmailModule } from '../email/email.module.js';
import { ContaRepository } from './conta.repository.js';
import { ContaService } from './conta.service.js';
import { ContaController } from './conta.controller.js';
import { EntregarConfirmacoesService } from './entregar-confirmacoes.service.js';
@Module({
  imports: [AuthModule, DatabaseModule, EmailModule],
  controllers: [ContaController],
  providers: [ContaRepository, ContaService, EntregarConfirmacoesService],
})
export class ContaModule {}
