import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { SmtpConfigurationRepository } from './smtp-configuration.repository.js';
import { PrismaSmtpConfigurationRepository } from './prisma-smtp-configuration.repository.js';
import { SmtpConfigurationService } from './smtp-configuration.service.js';
import { SmtpConfigurationController } from './smtp-configuration.controller.js';

@Module({
  imports: [DatabaseModule, AuthorizationModule],
  controllers: [SmtpConfigurationController],
  providers: [SmtpConfigurationService, { provide: SmtpConfigurationRepository, useClass: PrismaSmtpConfigurationRepository }],
  exports: [SmtpConfigurationService],
})
export class EmailModule {}
