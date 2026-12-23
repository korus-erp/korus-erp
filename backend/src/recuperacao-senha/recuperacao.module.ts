import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { RecuperacaoController } from './recuperacao.controller.js';
import { RecuperacaoService } from './recuperacao.service.js';
import { RecuperacaoRepository } from './recuperacao.repository.js';
import { PrismaRecuperacaoRepository } from './prisma-recuperacao.repository.js';
import { EmailModule } from '../email/email.module.js';
import { ProcessarRecuperacoesService } from './processar-recuperacoes.service.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [DatabaseModule, EmailModule, AuthModule],
  controllers: [RecuperacaoController],
  providers: [
    RecuperacaoService,
    ProcessarRecuperacoesService,
    { provide: RecuperacaoRepository, useClass: PrismaRecuperacaoRepository },
  ],
})
export class RecuperacaoModule {}
